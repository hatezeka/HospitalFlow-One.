# P04.03 — Shërbimet transaksionale dhe idempotenca

## Kufiri i shërbimit

Kontrolluesi deklaron rrugën dhe lejet, merr argumentet nga DTO-të e P04.01 dhe përdor projeksionin e P04.02. `HospitalContextService` ruan spitalin e përzgjedhur dhe identitetin e verifikuar për kërkesën. `ContextualOperationService` hap dhe përdor transaksionin e autorizuar. Çdo adapter zgjedh një rutinë PostgreSQL me emër fiks dhe argumente të lidhura. Rutinat ruajnë vendimet e domenit për rolin, marrëdhëniet me burimin, lifecycle-in dhe efektet. [Kontrata e sigurisë](backend-security-contracts.md) · [Kontratat SQL](backend-database-contracts.md) · [Kontrata e përgjigjeve](api-response-pagination-contracts.md)

`HospitalContextService.execute` riverifikon profilin aktiv, anëtarësinë dhe kushtet e metodës në çdo ekzekutim. `DatabaseService.runtimeTransactionAs` vërteton principalin `hospitalflow_runtime`, kufijtë e RLS në IAM dhe transaksionin e shkrueshëm për kyçjet e autorizimit. Identiteti vendoset me `set_config(..., true)`. Metadata e kontekstit dhe klienti `Prisma.TransactionClient` mbeten të lidhur me `HospitalTransaction` vetëm brenda callback-ut. Pas kthimit ose gabimit, scope-i mbyllet. Commit dhe rollback pastrojnë identitetin lokal para ripërdorimit të lidhjes. [Autorizimi kontekstual dhe RLS](contextual-authorization-rls.md)

Për leximet përdor `ContextualOperationService.execute`. Për mutacionet përdor `mutate` me politikë të zgjedhur nga shërbimi. `withinTransaction` merr scope-in aktiv, riverifikon lejet e hapit dhe ia kalon adapterit të njëjtin klient transaksional dhe spital. Një scope i formuar nga klienti, i mbyllur ose i lidhur me spital tjetër refuzohet nga mekanizmi i P03. Adapterët e përbërë marrin scope-in përmes argumentit dhe punojnë me transaksionin e dhënë. [Kodi i ekzekutimit](../../backend/src/modules/contextual-access/contextual-operation.service.ts)

Kufiri i marrjes së lidhjes mbetet deri në 1,500 ms. `DATABASE_TRANSACTION_TIMEOUT_MS` mbetet i konfigurueshëm me parazgjedhje 5,000 ms. Në një operacion të përsëritshëm ky kufi dhe `statement_timeout` zvogëlohen kur mbetet më pak kohë. Transaksionet kontekstuale ruajnë `READ COMMITTED` për kontrollet aktuale të burimit. Thirrjet e provider-it të identitetit përfundojnë para transaksionit të mutacionit. [DatabaseService](../../backend/src/modules/database/database.service.ts)

## Kontratat operative

`node scripts/inspect-transaction-bindings.mjs` në `backend/` nxjerr një inventar JSON të lidhjeve të zbatuara. Ai zgjedh rutinat nga manifesti ekzistues, kontrollon grantin runtime, mungesën e grantit publik dhe përputhjen e argumenteve të versionit dhe çelësit. Fushat e politikës së shërbimit dokumentojnë zgjedhjen e adapterit. Për wrapper-at `advance_task` dhe `create_task`, rutina e brendshme mban `claim` dhe `retain_result`. Runtime thërret wrapper-at e autorizuar. [Manifesti PostgreSQL](database-operation-manifest.json) · [Gjeneratori i inventarit](../../backend/scripts/inspect-transaction-bindings.mjs)

| Veprimi i integruar | Rutina dhe kufiri | Idempotenca dhe versioni | Efektet |
| --- | --- | --- | --- |
| Nisja e detyrës së caktuar | `hospitalflow_workflow.advance_task` me veprimin `START`. Query i lidhur me spitalin, kërkesën prind dhe detyrën. SQL riverifikon caktimin. | `advance_task` delegon te rutina e brendshme. Fingerprint-i përfshin detyrën, veprimin dhe versionin e detyrës. | Gjendja `IN_PROGRESS`, versioni, ngjarja dhe outbox në një transaksion. |
| Hapja e kërkesës me detyrë fillestare | `hospitalflow_workflow.create_request` me kategorinë Workflow `CLEANING`, pastaj `hospitalflow_workflow.create_task`. Secili hap merr lejen e vet dhe të njëjtin scope. | Dy operacione native me të njëjtin çelës dhe namespace-et `create_request` e `create_task`. Detyra e parë përdor versionin fillestar 0 të kërkesës së sapokrijuar. | Kërkesa dhe detyra kërkohen së bashku nga shërbimi. Dështimi i detyrës kthen prapa kërkesën, auditin, outbox-in dhe regjistrimin e çelësave. |
| Rezervimi operacional i pajisjes | `hospitalflow_equipment.reserve` me `OPERATIONS` të zgjedhur në server. Rutina kyç pajisjen dhe zbaton të drejtën e kujdestarisë dhe rezervimin kanonik. | `equipment_reserve` me version të pritshëm të pajisjes dhe fingerprint të pajisjes, qëllimit dhe versionit. | Rezervimi, versioni i asetit, ngjarja dhe outbox. |
| Leximi i inbox-it | `hospitalflow_communication.list_inbox` nga P04.02, me autorizim të marrësit, kufi dhe keyset. | Lexim pa kontratë idempotence dhe pa argument versioni. | Projeksion i autorizuar me kufi. |

Kompozimi operativ përdor një iniciativë të vetme për një kërkesë dhe detyrën e saj fillestare. Ai ruan kufirin e Workflow dhe kategorinë e tij gjenerike. Verifikimi i pavarur, vendimet klinike, kujdestaria dhe aprovimet njerëzore mbeten veprime të ndara. Thirrja e një metode që hap transaksion të ri nga një hap i kompozuar do të ndante kufirin atomik. Metodat e hapit marrin `HospitalTransaction` dhe e përdorin brenda callback-ut aktiv. Shërbimet me kufij të pavarur i përdorin metodat e tyre hyrëse pas përfundimit të transaksionit. Çelësi i hapit të kompozuar ndjek namespace-in e rutinës native. Rrugët e ardhshme që ndajnë një rutinë duhet të përcaktojnë identitetin semantik dhe ripërdorimin e çelësave para publikimit.

## Idempotency-Key dhe lifecycle-i

Rrugët e provës për mutacionet native marrin një `Idempotency-Key` të vetëm. Pranohet formati UUID me 36 karaktere, shenja ndarëse dhe vlerë jozero. Shkronjat normalizohen në të vogla. Header-at e dubluar, listat, vlerat e bashkuara dhe formatet e tjera refuzohen me `400 IDEMPOTENCY_KEY_INVALID`. Mungesa jep `400 IDEMPOTENCY_KEY_REQUIRED`. DTO-të e këtyre rrugëve refuzojnë `retryKey` në trup dhe query. Leximet vazhdojnë me kontratën e tyre të zakonshme. [Validimi i header-it](../../backend/src/http/idempotency-key.ts)

Klienti krijon çelësin për veprimin logjik dhe e ruan bashkë me parametrat semantikë të atij veprimi. Scope-i i regjistrit ekzistues është `(hospital_id, actor_auth_user_id, operation, key)`. `claim` përdor SHA-256 të paraqitjes së parametrave `jsonb` në PostgreSQL. Regjistrimi dhe kyçja e rreshtit kryhen në të njëjtin transaksion me mutacionin. Në commit ruhet UUID-ja e rezultatit; në rollback hiqet regjistrimi i papërfunduar. Fingerprint i ndryshëm me të njëjtin scope dhe çelës jep `409 IDEMPOTENCY_CONFLICT`.

Riprovimi i autorizuar me të njëjtat argumente kthen rezultatin e regjistruar nga rutina. Përgjigjja HTTP ndërtohet nga projeksioni aktual me `X-Request-Id` të kërkesës aktuale. Kodi mbështetet te ruajtja historike e databazës. Një proces i ardhshëm pastrimi kërkon qeverisje të veçantë. Kjo kontratë dokumenton vetëm rutinat e verifikuara. Një shërbim i ri duhet të verifikojë autorizimin para kthimit të rezultatit të mbajtur, scope-in dhe fingerprint-in e rutinës. [Kontrata native Workflow](shared-workflow.md#grafiku-kyçjet-dhe-idempotenca)

| Identiteti | Burimi dhe përdorimi |
| --- | --- |
| Korrelacioni HTTP | `X-Request-Id` nga middleware i P04.02. |
| Operacioni dhe burimi | Rutinë dhe veprim fiks në adapter, me burimin të lidhur nga DTO dhe konteksti. |
| Idempotenca | UUID i klientit brenda scope-it të rutinës SQL. |
| Auditi dhe outbox-i | UUID e ngjarjes e gjeneruar në SQL dhe e ripërdorur nga outbox-i. Identiteti dhe spitali vijnë nga transaksioni. |

## Konfliktet, riprovimi dhe rezultati i pakonfirmuar

Versioni për `START` dhe `reserve` validohet si integer në `[0, 2147483647]`. SQL kontrollon versionin aktual dhe gjendjen për operacionet e reja. Riprovimi identik riverifikon autoritetin përpara kthimit të rezultatit të mëparshëm, edhe kur versioni i burimit ka ndryshuar. Konflikti i njohur i versionit jep `409 EXPECTED_VERSION_CONFLICT`. Konfliktet e identifikuara të gjendjes, përfshirë rezervimin operacional kur pajisja ka rezervim të papërfunduar, japin `409 BUSINESS_STATE_CONFLICT`. Gabimet përdorin envelope-in e P04.02 dhe ruajnë `no-store`. [Hartëzimi P04.02](api-response-pagination-contracts.md#hartëzimi-sipas-kontekstit-sql)

Vetëm Workflow `START` aktivizon një riprovim pas një aborti teknik të konfirmuar. Politika lejon **dy tentativa gjithsej**, dritare monotone **6,500 ms**, pritje **25 ms** mes tentativave dhe të paktën **150 ms** buxhet për tentativën e dytë. Pritja e shkurtër i lë kohë transaksionit fitues të lirojë kyçjet. Çdo tentativë merr nga dritarja e mbetur një buxhet për marrjen e lidhjes dhe për transaksionin. Këto janë kufij ekzekutimi të zgjedhur për paketën lokale. Koha e raportimit mund të ndikohet nga koha e mbylljes së lidhjes dhe planifikimi i procesit. Adapteri pret përfundimin e `$transaction` përpara tentativës tjetër.

Riprovimi kërkon gabimin e brendshëm që identifikon `40P01`, `P2034` ose `40001` të konfirmuar si dështim serializimi. Kodi publik `409` ose `retryable` vetëm nuk mjafton si provë. Versioni i pritshëm, çelësi dhe parametrat mbeten të njëjtë. Profili, anëtarësia, lejet dhe marrëdhëniet riverifikohen në tentativën e re. Konfliktet e biznesit, gabimet e hyrjes, refuzimet, afatet e tejkaluara dhe humbja e lidhjes nuk aktivizojnë riprovimin automatik. Rezervimi dhe kompozimi nuk e aktivizojnë këtë politikë. [Politika e riprovimit](../../backend/src/modules/contextual-access/mutation-retry.ts) · [Trajtimi PostgreSQL i dështimeve të serializimit](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)

Kur callback-u përfundon dhe aplikacioni humb konfirmimin e commit-it pa provë të një refuzimi nga databaza, mutacioni kthen `503 TRANSACTION_OUTCOME_UNKNOWN`. Kjo gjendje nuk njofton rollback dhe nuk nis një mutacion tjetër. Klienti mund të paraqesë sërish të njëjtin çelës dhe të njëjtat argumente vetëm për një rutinë me këtë kontratë; lejet dhe marrëdhëniet verifikohen përsëri. Prova simuloi humbjen e konfirmimit në aplikacion pas një commit-i real të PostgreSQL, konfirmoi efektin e ruajtur, një tentativë të vetme automatike dhe replay me të njëjtin rezultat. Deadlock-u i provës u shkaktua nga dy lidhje reale PostgreSQL. Prova e serializimit përdori një `40001` të injektuar në SQL për të abortuar një transaksion real. [Provat e izoluara Workflow](../../backend/test/database/workflow.db-spec.ts) · [Kyçjet dhe deadlock-et PostgreSQL](https://www.postgresql.org/docs/18/explicit-locking.html)

## Shembull dhe checklist për modulet pasuese

Kontrolluesi i izoluar përdor header-in vetëm pasi guard-et dhe skema kanë kaluar.

```typescript
const retryKey = requireIdempotencyKey(request);
const result = await this.workflow.startTask(request, {
  requestId: path.requestId,
  taskId: path.taskId,
  version: body.version,
  retryKey,
});
return successResponse(request, started, result);
```

Për kompozim, orkestro hapat brenda një `mutate`. Secili hap përdor `withinTransaction(scope, permissions, ...)` dhe rutinën e vet. Testi verifikon se hapi i dytë sheh kërkesën e sapokrijuar në klientin e përbashkët, ndërsa një lidhje tjetër nuk e sheh para commit-it. Kontrolluesit ekzistojnë vetëm nën `backend/test/support/`. [Provë HTTP e ripërdorshme](../../backend/test/support/transaction-http.ts)

- [ ] Përcakto rutinën e miratuar, nënshkrimin, grantin, kontekstin e burimit dhe lejet e metodës.
- [ ] Deklaro DTO dhe projeksion të kontrolluar. Merr spitalin dhe aktorin nga scope-i i verifikuar.
- [ ] Përcakto versionin dhe çelësin vetëm aty ku i mbështet kontrata SQL. Provo konfliktin, replay dhe revokimin.
- [ ] Përdor transaksionin e besuar dhe klientin e kaluar për çdo hap të përbërë. Provo rollback të biznesit, auditit, outbox-it dhe çelësit.
- [ ] Aktivizo riprovimin vetëm me provë të abortit teknik dhe kontratë të qartë të operacionit. Provo mbetjen e buxhetit dhe autorizimin e ri.
- [ ] Verifiko projeksionin, korrelacionin, statuset HTTP dhe kufirin në artefaktin runtime.

## Handoff për P04.04

P04.04 merr nënshkrimet dhe kontratat e dokumentuara, inventarin JSON të adapterëve, DTO-të, projeksionet, statuset dhe provat e izolimit. Kandidatët për OpenAPI kërkojnë kontratë për header-in dhe dallimin mes `409`, `503 TRANSACTION_OUTCOME_UNKNOWN` dhe dështimit teknik të verifikuar. Politika e ruajtjes dhe pastrimit të çelësave, reconciliimi i automatizuar, publikimi i outbox-it dhe integrimet klinike mbeten për paketat dhe autorizimet përkatëse.

## Kriteret e pranimit

Identifikuesit TX dokumentojnë pranimin inxhinierik të P04.03. Identifikuesit e kërkesave të miratuara vazhdojnë në dokumentacionin e tyre.

| Kriteri | Statusi | Implementimi, prova dhe kufiri |
| --- | --- | --- |
| TX-01 | PASS | Inpute dhe rezultate të tipizuara në adapterët Workflow e Equipment. NestJS validoi DTO-të dhe projeksionet e rrugëve të izoluara. |
| TX-02 | PASS | `HospitalContextService.execute` përdor principalin runtime dhe identitet lokal. Regresioni provoi profilin, anëtarësinë, lejet, kufizimin READ ONLY dhe refuzimin e principalëve të tjerë. |
| TX-03 | PASS | `withinTransaction` përdor scope-in aktiv. Hapi i dytë pa rreshtin e pakomituar të hapit të parë, ndërsa lidhja tjetër s'e pa. Scope-i i mbyllur dhe spitali tjetër u refuzuan. Prova e kompozimit numëroi zero thirrje te metodat e klientit rrënjë. |
| TX-04 | PASS | Tri shërbime mutacioni përdorin rutina SQL të fiksuara në adapterë dhe parametra të lidhur. Inventari i pesë rutinave të përdorura nga shërbimet dhe leximi i inbox-it u kontrollua ndaj manifestit. |
| TX-05 | PASS | E2E provoi formatin, gjatësinë, mungesën, dublimin dhe normalizimin e UUID-së. PostgreSQL provoi scope-in me të njëjtin çelës për aktorë, spitale dhe operacione të ndryshme. |
| TX-06 | PASS | Replay ktheu të njëjtët identifikues të ruajtur për Workflow dhe Equipment. Prova pas commit-it të pakonfirmuar e përdori regjistrin ekzistues. Projeksioni dhe korrelacioni i përkasin kërkesës së re. |
| TX-07 | PASS | Ndryshimi i versionit ose parametrave semantikë me të njëjtin çelës dha `409 IDEMPOTENCY_CONFLICT`. Ruajtja mbështetet te fingerprint-i native. |
| TX-08 | PASS | Dy kërkesa identike për pajisjen morën të njëjtin rezervim me një version, një audit dhe një outbox. Provat Workflow verifikuan dublimin në rutinën native dhe një efekt për çelësin fitues të `START`. |
| TX-09 | PASS | Dy transaksione në lidhje fizike të ndryshme PostgreSQL konkurruan me të njëjtin version dhe çelësa të ndryshëm. Njëri ktheu 200 dhe tjetri 409. Versioni u rrit me një dhe replay i fituesit ruajti rezultatin. |
| TX-10 | PASS | `START` provoi deadlock real `40P01`, transaksion të freskët dhe një efekt të komituar. Provat unit verifikuan 2 tentativa, dritaren 6,500 ms dhe pritjen 25 ms. `40001` u injektua në SQL për abort real dhe testim të riverifikimit. |
| TX-11 | PASS | Humbja e konfirmimit u simulua në aplikacion pas commit-it real. U kthye `503 TRANSACTION_OUTCOME_UNKNOWN` me një tentativë automatike dhe me replay të autorizuar të rezultatit. Simulimi mbulon kontratën e aplikacionit. |
| TX-12 | PASS | Kërkesa dhe detyra fillestare u hapën në të njëjtin scope. Dështimi në hapin e detyrës anuloi gjendjen e pakomituar dhe çelësat. Kërkesa e korrigjuar me të njëjtin çelës kaloi. |
| TX-13 | PASS | Rollback la zero audit dhe outbox për kërkesën e dështuar. Commit ruajti aktorin, spitalin dhe UUID-në e ngjarjes së ndarë me outbox-in. Replay ruajti numrin e efekteve. |
| TX-14 | PASS | Provat refuzuan pas revokimit mes guard-it dhe transaksionit, mes tentativave, pas humbjes së rolit ose lidhjes me detyrën dhe pas pezullimit të anëtarësisë. |
| TX-15 | PASS | Regresioni i pool-it provoi ripërdorimin e të njëjtës lidhje për identitete të ndryshme pas commit, rollback dhe timeout. Variablat lokale u pastruan. |
| TX-16 | PASS | Provat HTTP verifikuan 400, 409, 503, projeksionin e sigurt të gabimit, `X-Request-Id` dhe `Cache-Control: no-store`. |
| TX-17 | PASS | Workflow `START`, rezervimi Equipment dhe kompozimi Workflow kaluan nga NestJS dhe Zod përmes autentikimit, RBAC dhe PostgreSQL 18 me principal të kufizuar. Artefakti verifikoi 404 për rrugët e provës. |
| TX-18 | PASS | Nënshkrimet, politikat, shembulli, checklist-a dhe kufijtë e ripërdorimit dokumentohen këtu për P04.04 dhe shërbimet P05–P15. |

[Provat Workflow](../../backend/test/database/workflow.db-spec.ts) · [Provat Equipment](../../backend/test/database/equipment.db-spec.ts) · [Regresioni i autorizimit](../../backend/test/database/authorization.db-spec.ts) · [Regresioni i kontekstit dhe pool-it](../../backend/test/database/hospital-context.db-spec.ts) · [Provat HTTP](../../backend/test/transactional-http.e2e-spec.ts) · [Provat unit të riprovimit](../../backend/src/modules/contextual-access/mutation-retry.spec.ts)

## Rezultatet e validimit

**P04.03 — PASS.** Suite-t u ekzekutuan me Vitest 4.1.12. Krahasimi i raporteve JSON sipas shtegut relativ, grupit dhe emrit të rastit verifikoi çdo test pararendës dhe numrin e përsëritjeve të tij.

| Suite | Pararendëse | Të reja | Të kaluara | Të dështuara | Të anashkaluara | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 203 | 10 | 213 | 0 | 0 | 18 |
| HTTP E2E | 150 | 12 | 162 | 0 | 0 | 10 |
| PostgreSQL | 568 | 7 | 575 | 0 | 0 | 22 |
| **Gjithsej** | **921** | **29** | **950** | **0** | **0** | **50** |

Katalogu i instaluar konfirmoi 17 skema, 245 tabela domeni me RLS, 261 politika, 23 role IAM, 338 leje, 776 lidhje rol–leje dhe 408 rutina runtime. U verifikuan 5 rutina identity sync, 9 rutina worker, 632 foreign keys, 3,146 kufizime dhe 845 indekse. Regresioni mbuloi ACL, RLS, kufijtë e `SECURITY DEFINER` dhe shkrimet e refuzuara drejtpërdrejt. Të 21 migrimet përputheshin me regjistrin SHA-256. Migrimi i fundit mbetet `20261205100000_integrate_patient_self_access_context` me `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. [Regjistri i migrimeve](database-integration.md) · [Prova e katalogut](../../backend/test/database/database-integration.db-spec.ts)

Artefakti u përgatit në një drejtori të përkohshme me 132 paketa runtime. Procesi `dist/main.js` u nis me `NODE_ENV=production`, PostgreSQL 18 në loopback dhe një provider sintetik HTTPS. Inventari i nisjes konfirmoi tetë rrugë ekzistuese GET. Publiket dhe autentikimi sintetik kthyen 200, kërkesa pa token 401, konteksti i paplotë 400 dhe tenant-i i huaj 403. Dështimi ose timeout-i i provider-it dha 503 me `no-store`. Pas ndalimit të databazës, `/health/ready` dha 503 dhe `/health` vazhdoi me 200. Të tri rrugët e provës së mutacionit, rrugët e tjera të provës dhe proceset teknike kthyen 404. Inspektimi i `dist/` verifikoi përjashtimin e skedarëve të testimit.

Komandat u nisën nga `backend/`, përveç rasteve të shënuara. `<prova>` dhe `<runtime>` përfaqësojnë direktoritë e izoluara të verifikimit.

| Komanda ose verifikimi | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | Prebuild `npm run prisma:generate` dhe `nest build` kaluan. Client 7.10.1 u gjenerua. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh pa paralajmërime në ekzekutimin final. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | Backend TypeScript. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | Mobile TypeScript. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 213 unit. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 162 HTTP E2E. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 575 PostgreSQL në 526.84 s. |
| `node <prova>/compare-inventory.mjs` | 0 | 921 rastet e mëparshme u gjetën. Shtesa neto 29. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma e vlefshme. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu i lejeve përputhet. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | Pesë lidhje të verifikuara, me grante dhe kontrata versioni e idempotence. |
| `Get-FileHash -Algorithm SHA256` dhe krahasimi me regjistrin | 0 | 21/21 migrime, skema Prisma, manifesti npm, lockfile dhe hyrja e MVP-së mobile. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakti i izoluar me lockfile runtime. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa të instaluara. |
| `node <runtime>/smoke.mjs` | 0 | TLS sintetik, startup, kontratat HTTP, gjendjet e disponueshmërisë dhe përjashtimi i rrugëve të testit. |
| `prisma migrate deploy` dhe përsëritja brenda smoke | 0 / 0 | Fillim i pastër me 21 migrime të përfunduara, pastaj asnjë migrim në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda smoke | 0 | Skema e instaluar përputhej me Prisma. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe pas. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje runtime para dhe pas. |
| `git diff --check` dhe `git status --short --branch` nga rrënja | 0 / 0 | Dega e autorizuar. Të 34 hyrjet lokale pararendëse u ruajtën. Git raportoi 10 skedarë të modifikuar dhe 25 hyrje të paversionuara. |

Gjatë validimit, lint-i sinjalizoi renditjen numerike pa krahasues në një provë të re. Krahasuesi u shtua dhe lint-i final doli pa paralajmërime. Dy skripte validimi u vendosën përkohësisht nën një shteg të pazgjidhur gjatë përgatitjes. U zhvendosën në direktoritë e izoluara dhe prova u ekzekutua atje. Dalja JSON e inventarit u normalizua në UTF-8 dhe u lexua me sukses. `git diff --check` dha vetëm njoftimet e konvertimit LF/CRLF për `AGENTS.md` dhe skedarin ekzistues `mobile/src/app/index.tsx`. Provat negative të identity sync dhanë 1 për nënshkrim të pavlefshëm dhe 2 për event të vjetruar ose profil të bllokuar, sipas kontratës ekzistuese.

## Kufijtë e verifikuar

Garancia e replay varet nga rutina e verifikuar, regjistri historik dhe autorizimi i momentit të kërkesës. Veprimet e jashtme dhe kërkesat për miratim të pavarur kanë kufijtë e tyre. Humbja e konfirmimit ishte simulim në aplikacion pas commit-it real. Dështimi i serializimit ishte abort me `40001` të injektuar. Deadlock-u përdori dy transaksione reale. Matjet dhe sjellja e artefaktit vlejnë për mjedisin e izoluar me të dhëna sintetike.
