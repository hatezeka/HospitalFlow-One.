# P04.01 — Arkitektura e API-së dhe validimi i kërkesave

**Statusi lokal i paketës PASS.**

## Fushëveprimi dhe kontratat bazë

HTTP përdor monolitin NestJS, adapterin Express, mekanizmin e identitetit të P03 dhe portat e kufizuara PostgreSQL të P02. Për çdo operacion të ri zgjidhen grupet e lejeve, marrëdhënia me burimin, rutina SQL, modeli i transaksionit dhe fushat e përgjigjes. Validimi DTO kontrollon formatin dhe kufijtë teknikë të hyrjes. Vendimi për aktorin, spitalin, lejet, gjendjen e burimit dhe efektet e operacionit mbetet te kufijtë e sigurisë dhe kontrata SQL. [Kontrata e sigurisë](backend-security-contracts.md) · [Kontratat e databazës](backend-database-contracts.md) · [Manifesti SQL](database-operation-manifest.json)

Rastet dhe kriteret e MVP-së mbeten te dokumentimi i projektit. Identifikuesit e P03 mbeten te matrica historike e 88 kritereve lokale. Drejtoria `docs/use-cases` nuk përmban një katalog shtesë në këtë checkout. API-01–API-14 janë kriteret inxhinierike të P04.01. [MVP](../../HARTA.md) · [Modeli i të dhënave](../../MODELI.md) · [Validimi P03](security-integration-validation.md)

## Rrugët dhe përputhshmëria

`configureHttpApplication` vendos një prefiks global `api` dhe aktivizon versionimin URI të NestJS. `@HospitalApiController('workflow')` deklaron `hospitals/workflow` me versionin `1`. Rrugët e autorizuara të biznesit marrin formën `/api/v1/hospitals/<domeni>/<burimi>`. `X-Hospital-Id` zgjedh spitalin në guard, me verifikim të pavarur të formatit dhe të anëtarësisë. [Versionimi i NestJS](https://docs.nestjs.com/techniques/versioning) · [Deklarimi i rrugës](../../backend/src/http/api-routes.ts)

| Rrugët ekzistuese GET | Kontrata e ruajtur |
| --- | --- |
| `/` | Teksti aktual i aplikacionit. |
| `/health` dhe `/health/ready` | Liveness me timestamp UTC. Readiness me provën e principalit runtime dhe me `503` kur PostgreSQL nuk është i gatshëm. |
| `/auth/me` | Identiteti i provider-it me `user.id` dhe `user.email`. |
| `/identity/profile` dhe `/identity/hospitals` | Profili aktiv dhe anëtarësitë vetjake. |
| `/hospitals/context` dhe `/hospitals/permissions` | Konteksti dhe aftësitë vetjake për spitalin e zgjedhur. |

Tetë rrugët përjashtohen sipas metodës dhe adresës nga prefiksi global dhe vazhdojnë të shërbehen në URL-të e mësipërme. Inventari i nisjes kontrollon klasifikimin P03, namespace-in, versionin, përjashtimet dhe kontratat për `@Body`, `@Query` dhe `@Param` të lidhura me operacionet e versionuara. Testi i prodhimit pret `404` për variantet e dyfishuara dhe rrugët e kontrolluesit të izoluar. [Inventari i nisjes](../../backend/src/modules/authorization/http-route-inventory.ts)

| Kategoria | Segmenti i propozuar pas `/api/v1/hospitals/` |
| --- | --- |
| Workflow, pacientë, infermierë dhe mjekë | `workflow`, `patients`, `nurses`, `doctors` |
| Takime, pastrim, ambulancë dhe emergjencë | `appointments`, `cleaning`, `ambulance`, `emergency` |
| Transport i brendshëm, mirëmbajtje, laborator dhe radiologji | `internal-transport`, `maintenance`, `laboratory`, `radiology` |
| Farmaci, ushqyerje dhe komunikim | `pharmacy`, `nutrition`, `communication` |

## Moduli, kontrolluesi dhe shërbimi

Paketat e domeneve organizojnë modulin, kontrolluesin, shërbimin aplikativ, kontratat e kërkesës dhe të përgjigjes, tipat e domenit dhe adapterin e operacionit nën `backend/src/modules/<domeni>/`. Komponentët HTTP të përbashkët janë nën `backend/src/http/`. Provat unit qëndrojnë pranë kodit. Provat HTTP dhe ato PostgreSQL qëndrojnë në `backend/test/` dhe `backend/test/database/`.

Deklaro lejet e metodës me `RequireAllPermissions` ose `RequireAnyPermission` sipas kontratës së operacionit. Merr hyrjen e klientit përmes skemave të plota të trupit, query-t ose parametrave. Përcill objektin `Request` për të marrë identitetin dhe kontekstin e vërtetuar në shërbim. Zgjidh shprehimisht fushat për adapterin dhe projekto përgjigjen në fund. Adapteri mund të ripërdorë `ContextualOperationService.execute` ose `HospitalContextService.execute` dhe `useHospitalTransaction` për rutinën e aprovuar. Kontrolli P03 riverifikon lejet në transaksionin e operacionit. [Adapteri Workflow](../../backend/src/modules/contextual-access/workflow-context.service.ts) · [Kufiri i transaksionit](hospital-transaction-context.md)

Kjo metodë e kontrolluesit sintetik provon rrugën reale NestJS dhe operacionin real `START`. Rutinën SQL dhe veprimin i zgjedh adapteri. Identifikuesit `requestId` dhe `taskId` janë burime të synuara. Aktori vjen nga kërkesa e verifikuar. [Shembulli i ripërdorshëm](../../backend/test/support/api-http.ts)

```typescript
const taskPath = z.strictObject({ requestId: uuidInput, taskId: uuidInput });
const startTaskBody = z.strictObject({
  version: boundedInteger(0, 2_147_483_647),
  retryKey: uuidInput,
});
const emptyQuery = z.strictObject({});
const taskStartedResponse = z.object({ taskId: uuidInput });

// Metodë në kontrolluesin me @HospitalApiController('workflow').
@Post('contract-probe/requests/:requestId/tasks/:taskId/start')
@HttpCode(200)
@RequireAllPermissions(...startTaskPermissions)
async start(
  @Req() request: Request,
  @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
  @Body({ schema: startTaskBody }) body: z.output<typeof startTaskBody>,
  @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
): Promise<z.output<typeof taskStartedResponse>> {
  const result = await this.workflow.startTask(request, {
    requestId: path.requestId,
    taskId: path.taskId,
    version: body.version,
    retryKey: body.retryKey,
  });
  return serializeResponse(taskStartedResponse, result);
}
```

## Validimi i kërkesave

`AppModule` regjistron `RequestValidationPipe` globalisht mbi `StandardSchemaValidationPipe` të NestJS. `@Body({ schema })`, `@Query({ schema })` dhe `@Param({ schema })` furnizojnë skemën Zod dhe `z.output` jep tipin pas validimit. Vlerat e transformuara vijnë vetëm nga transformimet e deklaruara në skemë. Përdor `z.strictObject` në rrënjë dhe në çdo objekt të ndërthurur. Deklaro kufijtë e tekstit dhe të listave, `z.enum` për vlerat e domenit dhe `z.boolean()` për boolean në JSON. `.optional()` lejon mungesën, `.nullable()` lejon `null` dhe rregulli i tekstit vendos nëse lejohet `''`. Prova sintetike e shënimit i dallon të tre rastet. [Skemat Zod](https://zod.dev/api) · [Pipe-i global](../../backend/src/http/request-validation.pipe.ts)

Mbrojtja nga caktimi masiv lidhet me listën e fushave të pranuara dhe me hartëzimin e shprehur të argumenteve. Subjekti, profili, anëtarësia efektive, rolet, lejet, principali, aktori i auditit apo verifikimit, timestamp-et e sistemit, gjendja e brendshme dhe pronësia vendosen nga autoriteti serveror ose SQL. Përdor tipa DTO të pavarur nga tipat e hyrjeve Prisma. Një ID burimi e vlefshme vazhdon të kërkojë provë të spitalit, të marrëdhënies prind–fëmijë dhe të lejes kontekstuale.

Rendi është middleware i transportit, autentikim, kontekst spitalor, RBAC, pipe i DTO-së, kontrollues, shërbim dhe transaksion. Header-at që lexohen nga guard-et validohen në guard. Validimi DTO ndalon thirrjen e operacionit të domenit kur hyrja është e pavlefshme. Leximet e IAM-it nga guard-et mund të kryhen më herët. Objektet me çelësa `__proto__`, `constructor` ose `prototype` refuzohen në çdo nivel para transformimit. Pipe-i refuzon struktura me më shumë se 32 nivele objektesh ose listash. [Rendi i ekzekutimit NestJS](https://docs.nestjs.com/faq/request-lifecycle)

## Fushat e ripërdorshme

| Hyrja | Rregulli |
| --- | --- |
| UUID për spital, pacient, episod, personel, departament dhe Workflow | `uuidInput` përdor formatin e përbashkët `8-4-4-4-12`, refuzon UUID zero, variante me kllapa, hapësira, vargje dhe tekste të bashkuara. Hyrja shkruhet me shkronja të vogla pas validimit. Guard-i i spitalit ruan kontrollin e pavarur të `X-Hospital-Id` dhe konfliktet me rrugën, query-n ose trupin. |
| Integer dhe boolean | `boundedInteger(min, max)` pranon integer JSON të sigurt. `integerQuery` pranon tekst decimal të plotë pa hapësirë, plus, zero udhëheqëse apo eksponent. `booleanQuery` pranon vetëm tekstet `true` dhe `false`. Parametrat skalarë të përsëritur arrijnë në DTO si lista dhe refuzohen. |
| Decimal i saktë | `decimalText(p, s)` kontrollon shifrat dhe kufijtë e kolonës `numeric(p,s)`. Përdor tekst decimal pa eksponent dhe ruaje saktësinë deri te SQL ose `Prisma.Decimal`. `numeric(24,6)` është kontrata ekzistuese e farmacisë. Domeni vendos shenjën, njësinë dhe kufijtë e biznesit. |
| Datë lokale | `localDateInput` pranon `YYYY-MM-DD` të vlefshme sipas kalendarit, përfshirë kontrollin e viteve të brishta. Përgjigjja mban datën lokale si tekst. |
| Instant dhe interval | `instantInput` pranon `YYYY-MM-DDTHH:mm:ss` me 0–3 shifra pas presjes dhe `Z` ose offset të shprehur `±HH:MM` deri në `±14:00`. Offset-i i panjohur `-00:00`, viti zero, datat e pavlefshme dhe tejkalimi i intervalit 0001–9999 në UTC refuzohen. `instantRangeInput` kërkon fillim para fundit pas normalizimit UTC. |
| Zona e spitalit dhe DST | `hospitalTimeZoneInput` kontrollon `UTC` ose formën rajonale IANA deri në 64 shenja me ICU të Node-it. Vlera ruhet me shkrimin hyrës. Katalogu PostgreSQL dhe rregullat e orarit të domenit vendosin zbatueshmërinë e zonës dhe përputhjen e një offset-i me spitalin. Instanti me offset mbetet i qartë gjatë kalimit verë/dimër. Dy paraqitjet e orës 02:30 me `+02:00` dhe `+01:00` përfaqësojnë dy instante. |

Përdor objekt të rreptë edhe për intervalet e datave lokale dhe përcakto kufijtë ose përfshirjen e ditës fundore në domenin që i përdor. [Rregullat kohore në kod](../../backend/src/http/time-fields.ts) · [Kontrata e vizitave](appointment-scheduling.md) · [Saktësia e farmacisë](pharmacy-coordination.md)

## Kufijtë HTTP dhe serializimi

`HTTP_BODY_LIMIT_BYTES` paracaktohet në 65,536 bajte dhe konfigurohet midis 1,024 dhe 1,048,576 bajteve. Adapteri Express pranon JSON të strukturuar dhe zbaton limitin mbi trupin. Trupat e versionuar me përmbajtje kërkojnë `application/json` me një header të vetëm `Content-Type`. Trupi i kompresuar refuzohet. Parser-i i formularëve vazhdon të mbulojë kërkesat ekzistuese jashtë `/api/v1`, brenda të njëjtit limit. Query-t lexohen pa strukturim me kllapa ose fshehje të përsëritjeve nga një kufi i parser-it. Zbatohen kufijtë e protokollit HTTP të serverit dhe të rrjetit ku vendoset aplikacioni. [Konfigurimi i transportit](../../backend/src/http/http-application.ts) · [Body parser i Express](https://expressjs.com/en/resources/middleware/body-parser/)

| Statusi | Sjellja e shtuar për P04.01 |
| --- | --- |
| `400` | `REQUEST_VALIDATION_FAILED` për DTO të pavlefshme. `REQUEST_BODY_INVALID` për JSON të keqformuar ose primitiv. `REQUEST_PATH_INVALID` për kodim të pavlefshëm të parametrave të adresës. |
| `413` | `REQUEST_BODY_TOO_LARGE` kur tejkalohet limiti. |
| `415` | `REQUEST_CONTENT_UNSUPPORTED` për tip ose kodim të pambështetur. |

Përgjigjet e mësipërme kanë kod dhe mesazh të qëndrueshëm pa vlera, çelësa të panjohur apo hollësi të validatorit. Përgjigjet ekzistuese të autentikimit, autorizimit dhe shërbimeve ruajnë strukturën e tyre. `Cache-Control: no-store` ruhet në rrugët e mbrojtura. Për namespace-in spitalor vendoset edhe për refuzimet e hershme të parser-it. [Gabimet e hyrjes](../../backend/src/http/request-errors.ts)

`serializeResponse` ndërton projeksionin e deklaruar me `z.object`, edhe në objektet e ndërthurura. Fushat e padeklaruara hiqen nga rezultati. Një rezultat që nuk plotëson skemën jep 500 të përgjithshme. `utcTimestampOutput` kthen `Date` në UTC me milisekonda, UUID-të kanë paraqitje të qëndrueshme dhe `Prisma.Decimal.toFixed()` ofron tekst decimal të saktë për skemën e daljes. `/auth/me` e përdor projeksionin e tipizuar dhe ruan fushat `user.id` e `user.email`, përfshirë `null` në email-in që mungon. [Serializimi](../../backend/src/http/response-dto.ts) · [Kontrolluesi Auth](../../backend/src/modules/auth/auth.controller.ts)

## Varësitë dhe kufizimet

`zod@4.6.7` është varësi runtime direkte pa varësi tranzitive shtesë. Përdor Standard Schema të NestJS 12.3.3, pa u varur nga konstruksioni i klasave nga hyrjet. Ndryshimi i lockfile kufizohet te deklarata e varësisë rrënjë dhe hyrja e Zod-it. PostgreSQL 18 dhe Prisma CLI, Client e Adapter PG 7.10.1 mbeten baza e provës. [Publikimi Zod](https://www.npmjs.com/package/zod/v/4.6.7)

Shembujt e biznesit ekzekutohen në aplikacion prove dhe me të dhëna sintetike, përfshirë START me principalin `hospitalflow_runtime`. Validimi i zonës në HTTP ndjek versionin ICU të Node-it, ndërsa PostgreSQL verifikon emrin në katalogun e tij. Parser-i JSON ndjek semantikën e platformës për çelësat e përsëritur brenda JSON-it. Hyrjet query skalare të përsëritura refuzohen. Skema e përbashkët nuk përfshin rregulla klinike ose konvertime të orareve lokale sipas institucionit.

P04.02 merr të njëjtin bootstrap, versionim, klasifikim të rrugëve, projeksione dhe kodet e validimit HTTP. Paketa pasuese kërkon vendime për kontratën e përgjithshme të gabimeve, paginimin me kufij të deklaruar, envelope-in e përgjigjeve dhe përputhshmërinë me konsumatorët e tetë rrugëve. Dokumentimi OpenAPI, ngarkimi i skedarëve, shërbimet e plota të domeneve dhe validimi klinik mbeten jashtë fushëveprimit të këtij raporti.


## Gjurmueshmëria API-01–API-14

| Kriteri | Provë e ekzekutuar | Statusi |
| --- | --- | --- |
| API-01 · Versionimi | Nest monton vetëm rrugën e provës në `/api/v1/hospitals`. Inventari refuzon versionin tjetër dhe HTTP kthen 404 për prefikset e dyfishuara ose të paplota. | PASS |
| API-02 · Përputhshmëria | E2E provon adresat, statuset dhe strukturat e tetë rrugëve GET. Artefakti verifikon funksionimin e tyre me principalin runtime dhe provider-in sintetik. | PASS |
| API-03 · Konventat e moduleve | Kontrolluesi i izoluar delegon me argumente të shprehura te `WorkflowContextService` dhe `ContextualOperationService`. | PASS |
| API-04 · DTO-të | E2E verifikon formatet, fushat e detyrueshme, `null`, mungesën, tekstin bosh, enum, objektet dhe listat e kufizuara. | PASS |
| API-05 · Pipe-i global | Validimi i skemës punon në HTTP dhe pengon hyrjen e pavlefshme të arrijë te operacioni. Startup refuzon `@Body()` pa skemë në një rrugë biznesi. | PASS |
| API-06 · Fushat e panjohura | Fushat e tepërta në trup, në objekte të ndërthurura dhe në query japin 400. Çelësat e rrezikshëm refuzohen para transformimit. | PASS |
| API-07 · Caktimi masiv | Testet HTTP refuzojnë autoritetin e dërguar nga klienti. Prova PostgreSQL konfirmon ruajtjen e detyrës dhe numëruesve të auditit, outbox-it e deduplikimit pas refuzimit. | PASS |
| API-08 · Identifikuesit | Rruga, query dhe trupi provojnë UUID të normalizuara dhe të pavlefshme. Guard-i ruan verifikimin e spitalit. Prindi i gabuar refuzohet në PostgreSQL. | PASS |
| API-09 · Datat dhe koha | Testet unit dhe HTTP verifikojnë kalendarin, offset-in, rendin UTC, DST dhe dallimin mes datës lokale dhe instantit. | PASS |
| API-10 · Numrat dhe enum | Testet pranojnë vetëm formatet skalare të deklaruara dhe ruajnë saktësinë e `numeric(24,6)` në tekst. | PASS |
| API-11 · Transporti | HTTP provon 400 për JSON të keqformuar, 413 pas kufirit, 415 për tip ose kodim dhe refuzim të query-t skalar të përsëritur. | PASS |
| API-12 · Serializimi | `/auth/me` ruan formën e tij. Një projeksion testues provon heqjen e fushave të brendshme, UTC, `null` dhe decimalin. | PASS |
| API-13 · Siguria | HTTP verifikon autentikimin, anëtarësinë dhe RBAC. Prova PostgreSQL kalon në transaksionin runtime me RLS dhe pastrim të identitetit lokal. Inventari i nisjes dhe regresioni P03 kalojnë. | PASS |
| API-14 · Modeli i provave | `api-http.ts` ripërdor konfigurimin e prodhimit, provider-in sintetik dhe adapterët ekzistues. Artefakti kthen 404 për të dy endpoint-et e provës dhe përjashton kodin e tyre. | PASS |

## Provat e regresionit

Regresioni u krye në degën `feature/hospitalflow-one-architecture` me PostgreSQL 18 dhe provider HTTPS sintetik në loopback.

| Suita | Baza P03.06 | Të reja | Kaluan | Dështuan | Kapërcyer |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit | 147 | 27 | 174 | 0 | 0 |
| HTTP E2E | 87 | 41 | 128 | 0 | 0 |
| PostgreSQL | 565 | 1 | 566 | 0 | 0 |
| Gjithsej | 799 | 69 | 868 | 0 | 0 |

Krahasimi i raporteve JSON sipas skedarit, grupit, titullit dhe numrit të paraqitjeve gjeti të 799 rastet paraprake. Prova e re PostgreSQL vërtetoi se refuzimet lënë detyrën, caktimin, auditin, outbox-in dhe deduplikimin në gjendjen e mëparshme. Kërkesa e pranuar bëri një tranzicion dhe regjistroi një event, një punë outbox dhe një rezultat deduplikimi. Lidhja e ripërdorur tregoi `hospitalflow_runtime` dhe subjekt lokal `null` pas transaksionit. [Prova Workflow](../../backend/test/database/workflow.db-spec.ts) · [Provat HTTP](../../backend/test/api-architecture.e2e-spec.ts)

Katalogu i migrimit mban 17 skema domeni, 245 tabela me RLS, 261 politika, 23 role IAM, 338 leje dhe 776 hartëzime rol–leje. Ai përmban 408 funksione runtime, 5 funksione të sinkronizimit IAM dhe 9 funksione të worker-it të njoftimeve. Suita PostgreSQL verifikoi edhe 632 FK, 3,146 kufizime, 845 indekse, grantet dhe operacionet RLS. U krahasuan të 21 checksum-et SHA-256. Migrimi i fundit `20261205100000_integrate_patient_self_access_context` përputhet me `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. `schema.prisma` dhe skedari hyrës i MVP-së ruajtën hash-et bazë. [Regjistri i migrimeve](database-integration.md) · [Prova e katalogut](../../backend/test/database/database-integration.db-spec.ts)

### Komandat

`<prova>` është dosja e përkohshme e raporteve JSON. `<runtime>` është dosja e artefaktit sintetik. Komandat npm dhe Vitest u ekzekutuan në `backend/`, TypeScript-i mobil në `mobile/`, ndërsa kontrollet Git dhe skriptet e krahasimit nga rrënja e projektit. Prova PostgreSQL përdori `NODE_ENV=test`, binarët PostgreSQL 18 dhe databaza fixture me prapashtesën `_test`.

| Komanda | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | `prisma generate` nga prebuild gjeneroi Client 7.10.1. `nest build` kaloi. |
| `npm.cmd run lint` | 0 | Oxlint me analiza tipesh kaloi. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | TypeScript backend. |
| `.\node_modules\.bin\tsc.cmd --noEmit` | 0 | TypeScript mobil. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 174 nga 174 në 15 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 128 nga 128 në 8 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 566 nga 566 në 22 skedarë. |
| `node <prova>/compare-inventory.mjs` | 0 | 799 raste të ruajtura dhe 69 të reja. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma e vlefshme. |
| `Get-FileHash -Algorithm SHA256` | 0 | Përputhje e të 21 migrimeve me regjistrin. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu i lejeve i sinkronizuar. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakti i përgatitur me lockfile runtime. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa runtime, përfshirë Zod. Inventari i `dist` gjeti zero skedarë testesh. |
| `node <runtime>/smoke.mjs` | 0 | Nisje e izoluar, provider sintetik HTTPS, autentikim, profil, kontekst, ndarje lejesh, `no-store` dhe përjashtim i rrugëve të provës. |
| `prisma migrate deploy` dhe përsëritja, ekzekutuar nga skripti smoke | 0 / 0 | 21 migrime të përfunduara dhe zero në pritje në ekzekutimin e dytë. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`, nga skripti smoke | 0 | Pa diferenca në klasterin e izoluar. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje, krahasuar me 0 në P03.06. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje runtime, krahasuar me 0 në P03.06. |
| `node <prova>/compare-dependencies.mjs <prova>/package.before.json <prova>/package-lock.before.json backend/package.json backend/package-lock.json` | 0 | Vetëm `zod@4.6.7` si varësi e re direkte. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Kontrolli whitespace kaloi. Dega dhe ndryshimet e mëparshme lokale u ruajtën. |

Gjatë smoke-it, liveness dhe readiness kthyen 200. Pas ndaljes së PostgreSQL, liveness mbeti 200, ndërsa readiness dhe konteksti kthyen 503. Rrugët teknike, kontekstuale dhe të provës P04.01 kthyen 404 në artefakt. Kodet e pritshme 1 dhe 2 të CLI-së së sinkronizimit verifikuan refuzimin e nënshkrimit dhe konfliktin e eventit. Skripti i përgjithshëm doli me 0.

Leximi fillestar `npm view` u ndal me `EACCES` brenda sandbox-it. Verifikimi dhe instalimi nga regjistri zyrtar përfunduan me lejen e mjedisit. Kontrolli paraprak TypeScript gjeti nënshkrimin gjenerik të pipe-it dhe tipe tepër të ngushta në parametrat e fixture-it. Nënshkrimi u përputh me NestJS, parametrat testues u deklaruan si `string` dhe lista e pritur e lejeve u kthye në array të zakonshëm. Inspektimi i lockfile-it të artefaktit përdori Node për JSON, sepse PowerShell 5.1 nuk mbështet `ConvertFrom-Json -AsHashtable`.

### Skedarët e paketës

- Në `backend/src/http/` u krijuan `api-routes.ts`, `http-application.ts`, `request-errors.ts`, `request-validation.pipe.ts`, `request-fields.ts`, `time-fields.ts`, `response-dto.ts`, `request-fields.spec.ts` dhe `time-fields.spec.ts`.
- Krijuar `backend/src/shared/identifier.ts`, `backend/test/api-architecture.e2e-spec.ts`, `backend/test/support/api-http.ts` dhe këtë raport.
- Përditësuar `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/config/app-config.ts`, `backend/src/config/app-config.spec.ts` dhe `backend/.env.example`.
- Përditësuar `auth/access-token.ts`, `auth/auth.controller.ts`, `authorization/http-route-inventory.ts`, `contextual-access/resource-input.ts`, `hospital-context/hospital-context.guard.ts` dhe `hospital-context/hospital-context.service.ts` nën `backend/src/modules/`.
- Përditësuar `backend/test/database/workflow.db-spec.ts`, `backend/package.json`, `backend/package-lock.json`, `AGENTS.md`, `overview.md` dhe `backend-security-contracts.md`.
