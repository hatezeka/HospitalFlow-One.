# P05–P15 — Udhëzuesi për operacionet e domenit

Përdor rastin e përdorimit dhe kriteret origjinale të paketës për të vendosur kufirin e operacionit. Zgjidh rutinën nga kontratat ekzistuese. Kontrolluesi deklaron rrugën, lejet dhe DTO-në. Shërbimi delegon te një adapter SQL fiks brenda transaksionit të verifikuar. Projekto rezultatin për klientin dhe shëno përgjigjen me `DocumentHttpOperation`. [Kontratat SQL](backend-database-contracts.md) · [Siguria](backend-security-contracts.md) · [OpenAPI](openapi-contracts.md)

## Modeli nga provat e integruara

Kontrolluesi testues Workflow përdor `HospitalApiController('workflow')`, `RequireAllPermissions(...startTaskPermissions)`, `@Param({ schema: taskPath })`, `@Body({ schema: versionBody })` dhe `@Query({ schema: noQuery })`. Tipi i argumenteve vjen nga `z.output`. `DocumentHttpOperation` deklaron `operationId`, projeksionin e suksesit dhe kodet e operacionit. Builder-i lexon DTO-në nga binding-u dhe lejet nga inventari i autorizimit. [Kontrolluesit e izoluar](../../backend/test/support/transaction-http.ts)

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

`SupabaseAuthGuard` siguron identitetin që përdor `requireVerifiedIdentity`. `HospitalContextService` zgjedh anëtarësinë dhe riverifikon profilin, spitalin dhe autorizimin gjatë ekzekutimit. Adapteri përdor `ContextualOperationService.mutate` për mutacionet dhe `execute` për operacionet ekzistuese të leximit. Me `withinTransaction` hapat e kompozuar përdorin të njëjtin scope aktiv, secili me lejet e tij. Rutina autoritative kontrollon burimin, lidhjet, versionin dhe lifecycle-in. [Adapteri Workflow](../../backend/src/modules/contextual-access/workflow-context.service.ts) · [Rezervimi Equipment](../../backend/src/modules/contextual-access/equipment-reservation.service.ts) · [Kompozimi Workflow](../../backend/src/modules/contextual-access/workflow-intake.service.ts)

Për listat, `pageResponse` përdor projeksionin dhe pozicionin e kthyer nga adapteri. Për krijim, trajto statusin dhe `Location` sipas kontratës. Për 204 regjistro statusin dhe lëre përgjigjen pa trup. Për secilën metodë testet krahasojnë dokumentimin me statusin, header-at dhe payload-in që del nga HTTP. [Inbox i izoluar](../../backend/test/support/inbox-http.ts) · [Kontratat e përgjigjeve](api-response-pagination-contracts.md)

## Checklist për çdo operacion të ardhshëm

| Nr. | Kërkesa | Kontrolli |
| ---: | --- | --- |
| 1 | Lidh Use Case dhe Acceptance Criteria të miratuara me operacionin. | Rishikim i kërkesave dhe gjurmueshmërisë. |
| 2 | Verifiko rutinën SQL, nënshkrimin, grantin dhe sjelljen. | Manifesti, inventari i lidhjeve dhe prova PostgreSQL. |
| 3 | Deklaro metodën e saktë dhe rrugën versionuar nën `/api/v1/hospitals`. | Inventari i nisjes, OpenAPI check dhe E2E. |
| 4 | Deklaro lejet e metodës dhe grupet `ALL` ose `ANY`. | Guard-i, katalogu IAM dhe inventari i nisjes. |
| 5 | Verifiko kontekstin e burimit, lifecycle-in dhe qasjen pas revokimit. | Rishikim, test negativ HTTP dhe test real PostgreSQL. |
| 6 | Lidh skema Zod strikte dhe tipi DTO për trupin, path dhe query. | Kontrolli i binding-ut në nisje, pipe global dhe provat e hyrjeve. |
| 7 | Përdor transaksionin e besuar, principalin runtime dhe klientin e scope-it. | Rishikim i adapterit dhe prova PostgreSQL me commit, rollback dhe RLS. |
| 8 | Lidh `Idempotency-Key` vetëm për rutinë me kontratë native. | Rishikim i nënshkrimit, prova të riparaqitjes, dublimit dhe konfliktit. |
| 9 | Valido expected version ku e kërkon kontrata SQL. | Zod, SQL dhe prova konkurrence e versioni të vjetruar. |
| 10 | Kthe projeksionin e kërkuar dhe metadata e përgjigjes. | E2E krahason JSON Schema me payload-in real dhe provon kufijtë e fushave. |
| 11 | Përdor katalogun e gabimeve dhe hartëzimin kontekstual. | Rishikim i diagnostikës dhe E2E i gabimeve të pritura. |
| 12 | Deklaro `operationId`, projektimin, statuset dhe kufizimet OpenAPI. | `openapi:generate`, `openapi:validate` dhe `openapi:check`. |
| 13 | Shto HTTP E2E pozitive dhe negative për operacionin. | Prova e statusit, korrelacionit, autorizimit, trupit dhe header-ave. |
| 14 | Provo thirrjen autoritative dhe invariantet me PostgreSQL 18 të izoluar. | RLS, ndarja e principalëve, efekte, audit, outbox dhe sjellja nën konkurrencë. |
| 15 | Ruaj rastet e mëparshme dhe kontrollo artefaktin runtime. | Regresioni i plotë, krahasimi i inventarëve, build, audit dhe smoke. |

Për P05.01 janë gati inventari HTTP, dokumenti OpenAPI, katalogu i lejeve, manifesti SQL, ekzekutuesi transaksional dhe provat e integrimit. Për operacionin e parë mbeten miratimi i scope-it, kontrata e burimit, matrica e lejeve, zgjedhja e rutinës dhe vendimet e projeksionit dhe lifecycle-it. Rrjedhat klinike, verifikimi me provider real dhe operacionet fizike kanë mjedise dhe kritere pranimi të veçanta. [Validimi i konsoliduar P04](core-backend-validation.md)
