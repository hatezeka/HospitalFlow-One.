# Kontrata e sigurisë për shërbimet backend P04–P15

Kjo kontratë përdor kufijtë e verifikuar të P03. Shërbimi i ri integron autorizimin SQL të domenit dhe prodhon provën e vet për secilin burim, veprim dhe përgjigje. Inventari SQL dokumenton rutinat ekzistuese. Çdo rrugë HTTP kërkon zgjedhjen dhe kontratën e saj të miratuar. [Manifesti i operacioneve](database-operation-manifest.json) · [Provat e integruara](security-integration-validation.md)

## Rruga dhe identiteti

1. Deklaro rrugën funksionale të versionuar nën `/api/v1/hospitals` me `HospitalApiController`. `SupabaseAuthGuard` vërteton kredencialin dhe mban identitetin e pandryshueshëm për kërkesën. `HospitalContextGuard` lexon `X-Hospital-Id` dhe verifikon profilin, lifecycle-in dhe anëtarësinë. `PermissionGuard` merr kërkesat e shprehura të metodës dhe klasës.
2. Përdor kodet e gjeneruara `PermissionCode`. `RequireAllPermissions` kërkon çdo kod të grupit. `RequireAnyPermission` kërkon së paku një kod të grupit. Grupet e klasës dhe metodës zbatohen së bashku. Alternativat deklarohen kur kontrata SQL e operacionit i mbështet.
3. Kontrolli i nisjes `inspectHttpRouteAuthorization` përdor të njëjtin klasifikues si guard-i. Rrugët e dokumentuara të autentikimit, profilit, anëtarësisë, kontekstit, aftësive dhe health përdorin kontratat e tyre ekzistuese.

Shembulli i izoluar përdor kontratën reale të Care dhe provon lidhjen e episodit me pacientin.

```typescript
@Get('patients/:patientId/encounters/:encounterId')
@RequireAllPermissions(...encounterContextPermissions)
async encounter(
  @Req() req: Request,
  @Param() ids: { patientId: string; encounterId: string },
) {
  await this.beforeOperation();
  return this.care.readEncounter(req, ids);
}
```

`beforeOperation` i përket kontrollerit të provës dhe përdoret për të kontrolluar revokimin pas guard-it. Grupet `ALL` dhe `ANY` kanë prova të veçanta për kompozimin. [Kontrolleri Care i izoluar](../../backend/test/support/contextual-http.ts) · [Prova e kompozimit](../../backend/test/authorization.e2e-spec.ts)

## Kufiri i transaksionit

- DTO-ja përmban parametrat e nevojshëm të operacionit. UUID-të e burimeve, versioni dhe çelësi i deduplikimit validohen para SQL. Identiteti vjen nga `requireVerifiedIdentity(request)` dhe konteksti i spitalit nga `HospitalContextService`. Spitali i dhënë nga kërkesa shërben për përzgjedhje dhe riverifikohet.
- Përdor `ContextualOperationService.execute` ose `HospitalContextService.execute` me një proces të tipizuar. Leja e metodës rivlerësohet brenda transaksionit. Adapteri merr klientin dhe spitalin nga `useHospitalTransaction`. Ndjek modelin e klientit të përbashkët edhe për thirrjet brenda shërbimit.
- Përdor rutinën SQL të miratuar, me emër fiks dhe parametra të lidhur. Për leximet RLS, `WHERE` lidh spitalin dhe burimet e çiftuara. Për mutacionet, rutina kontrollon marrëdhënien, statusin dhe versionin dhe zbaton ndryshimin në të njëjtin transaksion.
- Zgjidh izolimin sipas kontratës SQL. Ekzekutuesi i kontekstit ruan parazgjedhjen `REPEATABLE READ`. Adapterët kontekstualë përdorin `READ COMMITTED` me kontrollet aktuale në SQL. Rutinat e reja që kërkojnë kyçje mbajnë të njëjtin rend dhe kërkojnë transaksion të shkrueshëm.
- Vetëqasja e pacientit përdor `own_verified_patient_context(uuid,uuid)`. Qasja profesionale përdor marrëdhënien aktuale të ekipit Care. Ndarja e Emergjencës autorizon projeksionin e misionit në spitalin pritës. Inbox dhe thread varen nga marrësi ose pjesëmarrësi aktiv. [Care, Workflow dhe konteksti](contextual-authorization-rls.md)

## Përgjigjet dhe efektet

| Kufiri | Kontrata |
| --- | --- |
| Projeksioni | Kthe fushat e lejuara dhe listat e kufizuara sipas domenit. Përgjigjet e rrugëve të mbrojtura marrin `Cache-Control: no-store` që në guard-in e autentikimit. |
| Gabimet | 400 për hyrje, 401 për autentikim, 403 për lifecycle, anëtarësi ose leje të pamjaftueshme. 404 e përgjithshme për burim të filtruar ose jashtë kontekstit. 409 për versionin dhe konfliktet `40001` ose `40P01`. 503 për dështim infrastrukture. Përdor formatet e sigurta të shërbimeve ekzistuese. |
| Deduplikimi | Ruaj çelësin dhe argumentet në riprovimet e të njëjtit veprim. Autoriteti, aktori dhe marrëdhënia riverifikohen para kthimit të rezultatit ekzistues. Përmbajtje e ndryshuar ose version i vjetër ndjek kontratën e konfliktit. |
| Auditi dhe outbox | Shkrimi i gjendjes së domenit, auditimi, regjistrimi i rezultatit dhe outbox-i përdorin transaksionin autoritativ të domenit. Gabimi kthen prapa efektet. Job-i i worker-it përdor principalin e tij të kufizuar. |
| Readiness | Prova e gatishmërisë kontrollon login-in runtime, kufijtë RLS në IAM dhe shkrueshmërinë që kërkojnë kyçjet. Liveness vlerëson jetëgjatësinë e procesit. |

Në rishikimin e kodit identifikohen si shkelje autorizimi nga rolet e deklaruara nga klienti, nga ID-të e burimeve, nga rezultate të vjetra të guard-it ose nga referenca të inbox-it dhe Emergjencës. Shkelje janë edhe përdorimi i një klienti root ose owner-i në HTTP, shkrimet direkte të pambrojtura, zgjedhja e rutinës nga klienti dhe filtrimi pas një leximi të pakufizuar. Përzgjedhja e lejeve të metodës dhe zbatimi i kontrollit SQL duhet të jenë të dukshme në kod dhe në prova.

## Kriteret e pranimit për çdo modul

- [ ] Inventari i nisjes klasifikon rrugën. Metoda deklaron grupet e lejes së operacionit dhe përdor spitalin e verifikuar.
- [ ] Testi unit mbulon inputin dhe projeksionin e zgjedhur. Prova HTTP mbulon suksesin, autentikimin, lejen e munguar dhe përgjigjet e sigurta.
- [ ] Testi PostgreSQL përdor login-in runtime, RLS dhe rutinën reale. Mbulon burimin e lidhur, të palidhurin, një prind të gabuar dhe një spital tjetër.
- [ ] Shkrimi me version dhe çelës riprovimi provon rollback-un, auditin dhe outbox-in e justifikuar. Leja dhe marrëdhënia pas revokimit vlerësohen në përdorimin e radhës.
- [ ] Prova e konkurrencës dokumenton snapshot-in, kyçjet dhe rezultatet e vëzhguara. Identiteti lokal pastrohet në commit, rollback ose zëvendësim lidhjeje.
- [ ] Paketa ruan ndarjen e runtime, sync, worker dhe owner. Artefakti i prodhimit përmban vetëm rrugët e miratuara për paketën.
- [ ] Komandat e regresionit dhe mjedisi sintetik janë të riprodhueshme. Kërkesat e mjedisit real dhe klinik mbeten të shënuara për paketën përkatëse.

P04.01 lidh këtë kontratë me versionimin URI, DTO-të dhe validimin global pas guard-eve. Përpara aktivizimit të një rruge të re duhen kontrata e burimit dhe matrica e lejeve dhe e projeksionit për atë operacion. [Kontrata HTTP dhe shembujt](api-architecture-validation.md) · [Kontratat SQL](backend-database-contracts.md) · [Gjurmueshmëria P03](security-integration-validation.md)
