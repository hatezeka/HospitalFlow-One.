# P02.10.07 — Shërbimet e ushqyerjes dhe koordinimi dietik

## Fushëveprimi dhe burimet

P02.10.07 mbulon bazën PostgreSQL dhe Prisma për ushqyerjen spitalore. Specifikimet ekzistuese përmendin Nutrition si modul të planifikuar. Nuk u identifikua një katalog i veçantë i miratuar i rasteve të përdorimit. NT-01 deri në NT-12 i referohen propozimit të paketës. Supozimet e dokumentuara për këtë bazë përfshijnë një porosi të zakonshme për pacient, datë dhe kod periudhe, porcione të plota, kontroll konservator të deklaratave dhe verifikues të dytë për çdo provë përgatitjeje.

| Koncepti | Burimi autoritativ |
| --- | --- |
| Identiteti dhe autorizimi | Identiteti i verifikuar në backend. Profili, anëtarësia, rolet dhe lejet në `hospitalflow_iam`. `DatabaseService.transactionAs` vendos subjektin vetëm për transaksionin. |
| Pacienti, episodi dhe personeli | `hospitalflow_care`, përfshirë lidhjen e llogarisë, ekipin e kujdesit, specializimet dhe vendosjen e pacientit. |
| Departamenti, reparti, dhoma dhe shtrati | `hospitalflow_org`. Spitali dhe zona kohore vijnë nga `hospitalflow.hospitals`. |
| Kërkesa, përgjegjësia e detyrës dhe terminali | `hospitalflow_workflow` me kategorinë `NUTRITION_REQUEST` dhe detyrën e detyrueshme `NUTRITION_MEAL`. Ripërdoren caktimet, verifikimet, eskalimet, auditi, outbox-i dhe idempotenca. |
| Udhëtimi fizik i raportuar | `hospitalflow_transport.journeys`. Care ruan vendosjen klinike dhe lidhjen me dhomën. |
| Përkufizimet dietike, ndjeshmëritë ushqimore, menuja dhe kujdestaria e vaktit | `hospitalflow_nutrition`. Regjistri i barnave dhe rezervimet kohore të pajisjeve i përkasin domeneve të veta. |

## Autoriteti dietik dhe ndjeshmëritë

`clinical_policies` lidh spitalin me një specializim të konfiguruar të Care. Autorizimi, ndryshimi i kufizimeve dhe vendimi klinik për ndjeshmërinë kërkojnë mjekun e ekipit të episodit, specializim aktiv, lejen e veprimit dhe anëtarësi aktive. Një profesionist që ka lidhje të verifikuar me pacientin si llogari e vet nuk mund ta autorizojë veten. Katalogu përmban përkufizime të autorizuara me burim të atribuuar. Licenca profesionale dhe rregullat fiziologjike kërkojnë kontrata të veçanta.

Autorizimet dietike janë rishikime për pacientin dhe episodin. Secili përcakton një fillim dhe fund opsional. Intervali është gjysmë i hapur, nga `effective_from` deri te minimumi i afatit të deklaruar dhe kohës së zëvendësimit. Kufizimi PostgreSQL `nutrition_diet_no_overlap` ndalon intervalet konfliktuale. Për veprimet e zakonshme, autorizimi i njëjtë duhet të mbulojë kohën e kontrollit dhe fillimin e ardhshëm të periudhës, kur është e zbatueshme. [Intervalet PostgreSQL 18](https://www.postgresql.org/docs/18/rangetypes.html).

Kufizimet kanë lloj, shtrirje, interval kohe, burim dhe aktor. Mbështeten `ORAL_HOLD`, përbërësi, alergjeni, kategoria e kufizuar dhe tekstura e lejuar. Intervalet e zbatueshme kontrollohen deri në fund të periudhës së shërbimit. Ndryshimi e revokon versionin e mëparshëm dhe krijon një rekord të lidhur. Heqja e kufizimit kërkon të njëjtin autoritet dhe referencë të shprehur. Koha, kategoria dhe tekstura janë të konfiguruara nga profesionisti. Nuk ka kohëzgjatje apo rregulla klinike të paracaktuara.

Ndjeshmëria është një identitet i qëndrueshëm për spital, pacient, lloj `ALLERGY` ose `INTOLERANCE` dhe alergjen, kur njihet. Pacienti i lidhur e i verifikuar dhe anëtarët e autorizuar të Care mund të raportojnë. Evidenca e versionuar ruan `REPORTED`, `VERIFIED`, `DISPUTED` ose `RESOLVED`, anëtarësinë, personelin kur zbatohet, burimin, episodin dhe provën e mëparshme. Raporti i përsëritur ruhet si provë dhe nuk e dobëson vendimin klinik aktiv. Kur identiteti i alergjenit mungon, çështja kërkon rishikim. Vendimi i dokumentuar mund të korrigjojë ose zgjidhë evidencën sipas kontekstit. Regjistri mbulon vetëm ushqimin, me kufi të përcaktuar për integrimin e mëvonshëm me Pharmacy.

Preferenca është zgjedhje e deklaruar nga pacienti i verifikuar për një vakt, me kontekst dhe historik. Nuk ndryshon autorizimin dietik, kufizimet, raportet e alergjisë ose vendimin e përzgjedhshmërisë.

## Katalogu i përbërësve dhe deklaratat

Përbërësi dhe vakti kanë identitet të qëndrueshëm. Publikimet ruajnë emrin, burimin dhe versionin. Publikimi i vaktit lidh versionet e sakta të përbërësve, kategorinë, teksturën dhe përkufizimet dietike të lejuara. Një përbërës ose deklaratë shtohet vetëm në transaksionin e publikimit. Ndryshimet e mëvonshme kërkojnë rishikim të ri. Përzgjedhja e mëparshme ruan referencën e saj historike. Publikimi i mëvonshëm i vaktit ose përbërësit bllokon përdorimin e zakonshëm të evidencës së vjetruar derisa oferta të pasqyrojë një rishikim të vlefshëm.

Deklaratat për vaktin dhe përbërësin dallojnë `PRESENT`, `ABSENT`, `POSSIBLE`, `CROSS_CONTACT` dhe `UNKNOWN`. Për alergjenin përkatës të pacientit kërkohet mungesë e deklaruar veçmas për vaktin dhe për çdo përbërës. Deklaratat e munguara ose të panjohura mbeten të paplota. Prania, mundësia ose deklarimi i kontaktit të kryqëzuar bllokojnë vaktin kur ka kufizim ose raport për alergjenin. Një konflikt i kontestuar mbetet për rishikim. Flamujt e plotësisë dhe deklaratat janë të atribuuara te burimi. Përzgjedhshmëria mat përputhshmërinë me evidencën e regjistruar.

## Periudhat, menuja dhe kapaciteti

`service_periods` përfaqëson një periudhë të konfiguruar nga spitali për departament, datë lokale dhe kod. Instancat ruajnë zonën IANA dhe instancat UTC të fillimit e fundit. Kufiri përfundimtar është ekskluziv dhe mund të jetë mesnata pas datës së shërbimit. Hyrjet ISO me offset kontrollohen kundrejt zonës së spitalit. Testet mbulojnë orën që mungon gjatë kalimit pranveror dhe dy offset-et e orës së përsëritur në vjeshtë. Instancat e regjistruara mbajnë intervalin origjinal. Aktivizimi dhe historiku i ofertës ruhen me ndryshime të gjurmueshme.

`menu_offers` mban një vend për çdo vakt në një periudhë. `menu_revisions` mban deklarimet e radhës të kapacitetit, aktivizimit dhe rishikimit të vaktit. Kapaciteti është numër i plotë jo negativ. Porositë mbajnë porcione të plota pozitive dhe versionin e zgjedhur të ofertës. Projekcioni `committed` duhet të barazohet me shumën e rezervimeve `HELD`, `ISSUED` dhe `RETAINED`. Vetëm një `RELEASED` i vlefshëm zvogëlon angazhimin. Trigger-i i shtyrë kontrollon përputhjen e projekcionit të ofertës me revisionin dhe evidencën në commit. Kapaciteti përfaqëson deklarimin operativ të ofertës.

Një pacient mund të ketë vetëm një slot të zënë për datë dhe kod periudhe brenda spitalit. Kjo përfshin edhe kërkesat e përfunduara dhe përgatitjet që u mbyllën pa u realizuar. Anulimi rutinë para përgatitjes liron slotin dhe rezervimin. Modifikimi i suksesshëm në të njëjtën periudhë kontrollon përzgjedhshmërinë dhe kapacitetin, ruan zgjedhjen e mëparshme, liron mbajtjen e vjetër dhe kërkon rishikim e rezervim të ri. Modifikimi i dështuar ruan zgjedhjen dhe rezervimin e mëparshëm.

## Vlerësimi dhe ndryshimet në kontekst

| Vendimi | Kuptimi |
| --- | --- |
| `NO_KNOWN_CONFLICT` | Të dhënat e kërkuara dhe përputhja me deklaratat janë të pranishme. |
| `CONFLICT` | Mospërputhje me dietën, kufizim i zbatueshëm ose ekspozim i deklaruar për një alergjen përkatës. |
| `MISSING_INFORMATION` | Përbërja, plotësia ose mungesa e shprehur e alergjenit nuk është e dokumentuar. |
| `AUTHORIZATION_EXPIRED` | Mungon autorizimi efektiv për kohën e kontrollit ose periudhën e ardhshme. |
| `REVIEW_REQUIRED` | Alergjen i paidentifikuar, evidencë e kontestuar që prek vaktin ose version i vjetruar. |
| `UNAVAILABLE` | Episod, departament, periudhë, vakt ose ofertë jashtë gjendjes së vlefshme. |

Çdo ndryshim i autorizimit, kufizimit ose evidencës së ndjeshmërisë avancon versionin e kontekstit të pacientit. Kërkesat e hapura të atij pacienti marrin një ngjarje të minimizuar me identifikuesin e kërkesës. Përgatitja dhe verifikimi ruajnë kontekstin e saktë dhe provat e vjetra mbeten të lexueshme. Lëshimi dhe raportimi i dorëzimit kërkojnë gjeneratën aktuale dhe përsërisin kontrollin e përzgjedhshmërisë. Parakushtet vlejnë edhe kur ndryshimi erdhi nga një episod tjetër i të njëjtit pacient. Evidenca e dorëzimit që është komituar më parë mbetet histori.

## Gjendjet dhe kujdestaria

| Faza | Aktori dhe kushti | Rezultati |
| --- | --- | --- |
| Kërkesë e re | Pacienti me lidhje të verifikuar ose Care i caktuar në departamentin e kontekstit. Episod aktiv për shtrim, ofertë dhe dietë të përputhura. | Kërkesë Workflow, zgjedhje e versionuar dhe një detyrë e domosdoshme. |
| Rishikim dhe caktim | Personel i autorizuar i departamentit të ushqyerjes. Caktimi synon një punonjës tjetër aktiv dhe të përshtatshëm. | Vendim i ndarë për zgjedhjen, ofertë detyre, pranim ose refuzim i atribuueshëm. |
| Rezervim | Punonjësi i caktuar dhe i pranuar, zgjedhja e miratuar dhe kapacitet i mjaftueshëm. | `HELD` për të gjitha porcionet e kërkuara. |
| Përgatitje | Punonjësi i pranuar dhe kontroll i përsëritur i vaktit, rezervimit, sasive dhe kontekstit. | Provë me version dhe detyrë `PENDING_VERIFICATION`. |
| Verifikim | Person tjetër i autorizuar në departament, provë e saktë, kontekst aktual. | Vendim pozitiv ose negativ. Pas refuzimit një provë korrigjuese kërkon version dhe vendim të ri mbi të njëjtin angazhim të vlefshëm. |
| Lëshim | Punonjësi i pranuar, provë e miratuar, periudhë në fuqi dhe destinacion i vlefshëm. | Një lëshim regjistron kujdestarinë dhe zgjidh rezervimin si `ISSUED`. |
| Dorëzim i raportuar | Punonjësi i pranuar, lëshim ekzistues, vendosje e njëjtë dhe dietë ende e vlefshme. | Një evidencë dorëzimi për lëshimin. |
| Pranim | Pacienti i lidhur ose infermieri i autorizuar i ekipit. | Pranim i sasisë së saktë ose dëshmi mospërputhjeje me eskalim. |
| Përfundim | Personeli i autorizuar pas pranimit dhe zgjidhjes së përjashtimeve. | Detyra dhe kërkesa `COMPLETED`. Nuk regjistrohet konsum. |
| Anulim ose përjashtim | Pacienti, Care ose operacionet sipas veprimit. Vendimi i përjashtimit kërkon aktor tjetër dhe referencë. | Para përgatitjes mund të lirohet kapaciteti. Pas përgatitjes, kapaciteti ruhet si `RETAINED` ose `ISSUED` deri në një dispozicion të dokumentuar. |

Destinacioni bazohet te vendosja efektive në Care dhe topologjia aktive e Organization. Dhomat nga lëshimi dhe raportimi duhet të kenë të njëjtin regjistrim efektiv. Udhëtimi aktiv në Transport ose vendosjet kontradiktore bllokojnë dorëzimin rutinë, edhe kur shtrati ose dhoma origjinale mbeten të alokuara. Riorientimi fizik kërkon rrugë të autorizuar më vete. Evidenca e lëshimit ruan dhomën, kohën dhe aktorët përkatës. Pranimi ruan kujdestarinë e deklaruar. Refuzimi, dëmtimi, çështja e vendndodhjes dhe mospërputhja kanë evidencë me eskalim Workflow.

Përjashtimi për vendndodhjen ose disponueshmërinë mund të zgjidhet për vazhdim vetëm para dorëzimit dhe pas rivlerësimit. Mbyllja pa realizim ruan sasinë e përgatitur ose të lëshuar. Referenca e dispozicionit ruan evidencë operative të deklaruar. Trajtimi fizik, rikthimi në përdorim dhe zëvendësimi i jashtëzakonshëm mbeten të shtyrë.


## Kontrolli i qasjes dhe privilegjet

| Operacioni | Kushtet e kontekstit |
| --- | --- |
| Katalogu, deklaratat dhe politika | Administratori spitalor me lejen e posaçme. Konfigurimi i periudhës dhe ofertës lejon edhe administratorin e departamentit aktiv. |
| Qasja e pacientit | Profil, spital dhe anëtarësi aktive, rol `PATIENT`, lidhje e pambaruar me regjistrin e verifikuar të pacientit. Krijimi, ndryshimi i kujdestarisë dhe preferencat kërkojnë episod aktiv për shtrim. |
| Raportimi i asistuar | Personeli aktiv me rol, leje efektive dhe ekipin e episodit. Hapja nga stafi kontrollon edhe departamentin e vendosjes aktuale. |
| Autoriteti klinik | Mjeku i ekipit me specializimin që konfiguron spitali. Përjashtohet vetëautorizimi. Raporti i pacientit dhe vendimi klinik kanë provenance të dallueshme. |
| Personeli i ushqyerjes | Caktim departamental. Rezervimi, përgatitja, lëshimi dhe dorëzimi kërkojnë detyrë të pranuar. Verifikuesi nuk mund të jetë autori i përgatitjes. |
| Leximi dhe kujdestaria | Projekcioni operativ jep përzgjedhjen, sasinë, gjendjen dhe evidencën e punës. Dhoma e lëshimit shfaqet vetëm për pacientin, Care-in përkatës ose punonjësin e caktuar. Historiku klinik filtrohet për pacient dhe Care. |
| Veprime të jashtme | Nutrition nuk merr leje mbi rezultatet Lab, draftet dhe raportet e Radiologjisë, historikun e barnave, shënimet klinike ose rastet e emergjencës. Qasja e ardhshme në një rezultat kërkon version të publikuar dhe kontratë të autorizuar. |

### Lejet e shtuara

Parashtesa e kodeve në tabelë është `nutrition.`. Janë 33 leje dhe 71 lidhje të reja me shtatë role ekzistuese.

| Roli | Lejet |
| --- | --- |
| `HOSPITAL_ADMIN` | `catalog.read`, `catalog.manage`, `ingredient.manage`, `allergen.manage`, `policy.manage`, `menu.manage`, `capacity.manage`, `capacity.read` |
| `DEPARTMENT_ADMIN` | `catalog.read`, `menu.manage`, `capacity.manage`, `capacity.read` |
| `PATIENT` | `catalog.read`, `context.read`, `allergy.report`, `preference.manage`, `request.create.self`, `request.read`, `request.modify`, `request.cancel`, `delivery.confirm`, `exception.report`, `history.read` |
| `DOCTOR` | `catalog.read`, `context.read`, `allergy.report`, `request.create.assisted`, `request.read`, `request.modify`, `request.cancel`, `exception.report`, `history.read`, `diet.authorize`, `restriction.manage`, `allergy.verify` |
| `NURSE` | `catalog.read`, `context.read`, `allergy.report`, `request.create.assisted`, `request.read`, `request.modify`, `request.cancel`, `delivery.confirm`, `exception.report`, `history.read` |
| `HEAD_NURSE` | `catalog.read`, `context.read`, `allergy.report`, `request.create.assisted`, `request.read`, `request.modify`, `request.cancel`, `delivery.confirm`, `exception.report`, `history.read` |
| `NUTRITION_STAFF` | `catalog.read`, `capacity.read`, `request.read`, `request.review`, `allocation.reserve`, `allocation.release`, `task.assign`, `task.accept`, `preparation.record`, `preparation.verify`, `delivery.issue`, `delivery.record`, `exception.report`, `exception.resolve`, `request.complete`, `history.read` |

| Roli i databazës | RLS dhe privilegjet |
| --- | --- |
| Pronari i migrimit | Zotëron skemën dhe DDL-në. Zbatohen kufizimet, trigger-at e formës dhe mbrojtja e historikut. |
| `hospitalflow_runtime` | `USAGE` në skemë dhe tipat enum për thirrjet. Asnjë grant tabele. 30 politika `nutrition_runtime_deny` me `USING (false) WITH CHECK (false)`. `EXECUTE` vetëm te 40 hyrjet `SECURITY DEFINER`, me `search_path = pg_catalog, pg_temp` dhe referenca të kualifikuara. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Pa grant te skema, tabelat, tipat enum ose funksionet e Nutrition. |
| Çdo rol tjetër i kufizuar | Asnjë qasje pa grant të posaçëm. |

## Transaksionet dhe konkurrenca

1. Konteksti mbyllet në rendin **episod → pacient për qasje të përbashkët → rresht i versionit të kontekstit të pacientit → kërkesë Workflow → kërkesë Nutrition**. Zgjedhjet, caktimet, përgatitja, vendimet dhe kujdestaria serializohen nga kërkesa. Kur një ndryshim klinik njofton disa kërkesa të hapura, merr prindërit Workflow në rend UUID. Kjo shmang marrjen e një bllokimi te kujdestaria përpara FK-së së prindit.
2. Veprimet mbi oferta marrin departamentet, periudhat, vaktet, përbërësit dhe ofertat në atë rend. Çelësat brenda një grupi merren në rend UUID. Rezervimi dhe ndryshimi i deklarimit të kapacitetit përditësojnë të njëjtin rresht. Ndryshimi i mëvonshëm i ofertës kontrollon sasinë e angazhuar dhe nuk mund ta ulë kufirin nën atë sasi.
3. Kujdestaria merr bllokimin e vendosjes efektive dhe kontrollon topologjinë mbasi disponueshmëria e porcionit është e qëndrueshme. Transport dhe Care përdorin bllokimin e episodit gjatë ndryshimeve të kontekstit. Ushqyerja bllokon destinacionin e pasigurt.
4. Raportimi i alergjisë, ndryshimi dietik, përgatitja dhe dorëzimi marrin të njëjtin rresht të kontekstit. Pika e renditjes për ndryshimin klinik është avancimi i versionit nën bllokim. Dorëzimi merret si i autorizuar kur, ndërsa mban bllokimin, regjistron evidencën me versionin dhe përzgjedhshmërinë e kontrolluar dhe transaksioni komitohet. Nëse ndryshimi klinik merr bllokimin i pari, kontrolli i ri bllokon dorëzimin e papërputhshëm. Nëse dorëzimi komitohet i pari, ndryshimi ruan evidencën historike. Snapshot-et e vjetra që kërkojnë një rresht të përditësuar kthejnë konflikt serializimi.
5. `workflow.idempotency` lidh spitalin, subjektin e verifikuar, operacionin, UUID-në, hash-in e argumenteve dhe rezultatin. Autorizimi i aktorit rishikohet përpara ripërdorimit. Përsëritja me të njëjtën kërkesë nuk krijon një kujdestari ose rezervim shtesë. Konflikti i versionit (`40001`) kërkon rilexim dhe rivlerësim. `42501` shpreh mohim autorizimi, `23514` gjendje të papajtueshme e `23505` duplikat ose ripërdorim të ndryshëm të çelësit. [Bllokimet PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html).

Kriteri ekzistues i Care bllokon mbylljen e episodit me një përgjegjësi aktive Workflow. Mbyllja dhe krijimi i kërkesës konkurrojnë mbi të njëjtin episod. Kërkesa e mbyllur, vendimet, caktimet dhe evidenca ushqimore mbeten historikë. Përgatitja ose lëshimi pa zgjidhje nuk trajtohen si kapacitet i lirë. Leximi pas mbylljes ende kërkon lidhje të autorizuar.

## Auditimi, outbox-i dhe P02.11

Ngjarjet përdorin `workflow_events` dhe `outbox`, me aktorin, spitalin, burimin, identifikuesin e kërkesës kur zbatohet, llojin `nutrition.*` dhe evidencën e korrelacionit të transaksionit. Ngjarjet lidhen me konfigurimin, deklaratat, dietën, ndjeshmërinë, kërkesën, rishikimin, caktimin, kapacitetin, përgatitjen, vendimin, kujdestarinë, pranimin, përjashtimin dhe terminalin. Ndryshimi në kontekst shënon kërkesat e hapura. Përjashtimi krijon eskalim të lidhur në Workflow, i cili zgjidhet në të njëjtin transaksion me vendimin. Gjenerimi i evidencës nuk dërgon njoftim.

Për P02.11, kontrata ka `event_id` si çelës deduplikimi, spitalin dhe llojin e ngjarjes në envelope, `schema_version=1`, dhe vetëm `resourceId` dhe `requestId` kur ekziston. Publikuesi i ardhshëm duhet të ruajë korrelacionin, të verifikojë spitalin dhe kontekstin e objektit, të kufizojë destinacionet te ekipi i Care, pacienti i lidhur dhe punonjësi ose menaxhuesi i autorizuar sipas ngjarjes, dhe të deduplifikojë riprovimet. Një event për kontekst të ndryshuar ose përjashtim mund të kërkojë pranim të veçantë operacional. Pranimi i mesazhit do të jetë evidencë tjetër nga pranimi i vaktit. Payload-i nuk mbart alergjinë, dietën, diagnozën, identitetin e pacientit ose udhëzime klinike. Publikimi aktual mbetet në pritje.


## ERD

```mermaid
erDiagram
    HOSPITAL ||--o| CLINICAL_POLICIES : "autoritet"
    CARE_SPECIALIZATION ||--o{ CLINICAL_POLICIES : "specializim"
    PATIENT ||--o| PATIENT_CONTEXTS : "kontekst"
    PATIENT ||--o{ ENCOUNTER : "episode"
    ENCOUNTER ||--o{ DIETARY_AUTHORIZATIONS : "revizione"
    DIET_DEFINITIONS ||--o{ DIETARY_AUTHORIZATIONS : "dietë"
    ENCOUNTER ||--o{ DIETARY_RESTRICTIONS : "kufizime"
    PATIENT ||--o{ FOOD_SENSITIVITIES : "identitete"
    FOOD_SENSITIVITIES ||--|{ SENSITIVITY_EVIDENCE : "evidencë"
    ENCOUNTER ||--o{ SENSITIVITY_EVIDENCE : "origjinë"
    ALLERGENS o|--o{ FOOD_SENSITIVITIES : "alergjen kur dihet"
    ALLERGENS ||--o{ INGREDIENT_ALLERGENS : "deklaratë"
    INGREDIENTS ||--o{ INGREDIENT_REVISIONS : "revizione"
    INGREDIENT_REVISIONS ||--o{ INGREDIENT_ALLERGENS : "burim"
    INGREDIENT_REVISIONS ||--o{ MEAL_INGREDIENTS : "komponentë"
    MEALS ||--o{ MEAL_REVISIONS : "revizione"
    MEAL_REVISIONS ||--o{ MEAL_INGREDIENTS : "përbërje"
    MEAL_REVISIONS ||--o{ MEAL_ALLERGENS : "deklaratë"
    ALLERGENS ||--o{ MEAL_ALLERGENS : "alergjen"
    MEAL_REVISIONS ||--|{ MEAL_DIETS : "përputhshmëri"
    DIET_DEFINITIONS ||--o{ MEAL_DIETS : "dietë"
    ENCOUNTER ||--o{ PREFERENCES : "preferenca"
    MEALS ||--o{ PREFERENCES : "vakt"
```

```mermaid
erDiagram
    DEPARTMENT ||--o{ SERVICE_PERIODS : "shërbim"
    SERVICE_PERIODS ||--o{ MENU_OFFERS : "oferta"
    MEALS ||--o{ MENU_OFFERS : "vakte"
    MENU_OFFERS ||--|{ MENU_REVISIONS : "revizione"
    MEAL_REVISIONS ||--o{ MENU_REVISIONS : "përbërje"
    WORKFLOW_REQUEST ||--o| NUTRITION_REQUEST : "zgjerim"
    WORKFLOW_REQUEST ||--|{ WORKFLOW_TASK : "detyrë"
    SERVICE_PERIODS ||--o{ NUTRITION_REQUEST : "periudhë"
    NUTRITION_REQUEST ||--|{ SELECTIONS : "zgjedhje"
    MENU_REVISIONS ||--o{ SELECTIONS : "ofertë"
    DIETARY_AUTHORIZATIONS ||--o{ SELECTIONS : "autorizim"
    PREFERENCES o|--o{ SELECTIONS : "preferencë opsionale"
    SELECTIONS ||--o| REQUEST_REVIEWS : "rishikim"
    SELECTIONS ||--o{ PORTION_RESERVATIONS : "angazhim"
    PORTION_RESERVATIONS ||--o{ PREPARATIONS : "evidencë"
    WORKFLOW_VERIFICATION ||--o| PREPARATIONS : "provë"
    PREPARATIONS ||--o| PREPARATION_VERIFICATIONS : "vendim"
    PREPARATION_VERIFICATIONS ||--o| ISSUES : "lëshim"
    CARE_LOCATION ||--o{ ISSUES : "destinacion"
    ISSUES ||--o| DELIVERIES : "raportim"
    DELIVERIES ||--o| RECEIPTS : "pranim"
    NUTRITION_REQUEST ||--o{ DELIVERY_EXCEPTIONS : "përjashtime"
    WORKFLOW_ESCALATION ||--o| DELIVERY_EXCEPTIONS : "përgjegjësi"
```

## Fjalori i të dhënave

Të 30 tabelat janë në `hospitalflow_nutrition`. Kolonat, `DEFAULT`, kufizimet dhe çelësat vijnë nga SQL. PK dhe UNIQUE krijojnë indekset e tyre. Exclusion GiST ripërdor `btree_gist` ekzistues. [Migrimi SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql) · [Modelet Prisma](../../backend/prisma/schema.prisma).

| Tipi | Vlerat |
| --- | --- |
| `declaration_status` | `PRESENT`, `ABSENT`, `POSSIBLE`, `CROSS_CONTACT`, `UNKNOWN` |
| `restriction_kind` | `ORAL_HOLD`, `INGREDIENT`, `ALLERGEN`, `CATEGORY`, `TEXTURE` |
| `sensitivity_kind` | `ALLERGY`, `INTOLERANCE` |
| `sensitivity_status` | `REPORTED`, `VERIFIED`, `DISPUTED`, `RESOLVED` |
| `actor_source` | `PATIENT`, `CARE` |
| `preference_kind` | `PREFER`, `AVOID` |
| `eligibility_status` | `NO_KNOWN_CONFLICT`, `CONFLICT`, `MISSING_INFORMATION`, `AUTHORIZATION_EXPIRED`, `REVIEW_REQUIRED`, `UNAVAILABLE` |
| `portion_state` | `HELD`, `RELEASED`, `ISSUED`, `RETAINED` |
| `exception_reason` | `PATIENT_UNAVAILABLE`, `PATIENT_DECLINED`, `DESTINATION`, `INCORRECT_MEAL`, `CONTEXT_CHANGED`, `INCOMPLETE_DECLARATION`, `RECEIPT_DISCREPANCY`, `DAMAGED`, `CANCELLATION_REQUESTED` |
| `exception_outcome` | `CONTINUE`, `CLOSE_UNFULFILLED` |

### `clinical_policies`

Autoriteti klinik i konfiguruar për spital.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `specialization_id` | `uuid NOT NULL` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `patient_contexts`

Versioni që serializon gjendjen klinike për pacient.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |

- `PRIMARY KEY (hospital_id,patient_id)`
- `FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `allergens`

Identiteti i konfiguruar i alergjenit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `label` | `varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `ingredients`

Identiteti i qëndrueshëm i përbërësit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `ingredient_revisions`

Emri, burimi dhe plotësia e versionuar.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `ingredient_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `label` | `varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `declarations_complete` | `boolean NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `published_by_staff_id` | `uuid NOT NULL` |
| `published_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `recorded_xid` | `varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,ingredient_id,revision)`
- `UNIQUE (hospital_id,ingredient_id,id)`
- `FOREIGN KEY (hospital_id,ingredient_id) REFERENCES hospitalflow_nutrition.ingredients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `ingredient_allergens`

Deklarata e atribuueshme për revizionin e përbërësit.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `ingredient_revision_id` | `uuid NOT NULL` |
| `allergen_id` | `uuid NOT NULL` |
| `declaration` | `hospitalflow_nutrition.declaration_status NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |

- `PRIMARY KEY (hospital_id,ingredient_revision_id,allergen_id)`
- `FOREIGN KEY (hospital_id,ingredient_revision_id) REFERENCES hospitalflow_nutrition.ingredient_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `diet_definitions`

Përkufizimi dietik me burim të spitalit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `label` | `varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `dietary_authorizations`

Autorizimi klinik në interval gjysmë të hapur.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `diet_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `effective_from` | `timestamptz(3) NOT NULL CHECK (isfinite(effective_from))` |
| `effective_until` | `timestamptz(3) CHECK (isfinite(effective_until))` |
| `superseded_at` | `timestamptz(3)` |
| `supersedes_id` | `uuid UNIQUE` |
| `authorized_by_staff_id` | `uuid NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,encounter_id,revision)`
- `CONSTRAINT dietary_authorizations_encounter_id_id_uq UNIQUE (hospital_id,patient_id,encounter_id,id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,diet_id) REFERENCES hospitalflow_nutrition.diet_definitions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT dietary_authorizations_encounter_id_supersedes_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,supersedes_id) REFERENCES hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,authorized_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (effective_until IS NULL OR effective_until>effective_from)`
- `CHECK (superseded_at IS NULL OR (isfinite(superseded_at) AND superseded_at>=effective_from AND (effective_until IS NULL OR superseded_at<effective_until)))`
- `CHECK ((revision=1)=(supersedes_id IS NULL))`
- `CONSTRAINT nutrition_diet_no_overlap EXCLUDE USING gist ( hospital_id hospitalflow_extensions.gist_uuid_ops WITH =, encounter_id hospitalflow_extensions.gist_uuid_ops WITH =, tstzrange(effective_from,LEAST(effective_until,superseded_at),'[)') WITH && )`

### `dietary_restrictions`

Kufizimi temporal me shtrirje dhe revokim.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `kind` | `hospitalflow_nutrition.restriction_kind NOT NULL` |
| `ingredient_id` | `uuid` |
| `allergen_id` | `uuid` |
| `policy_code` | `varchar(24) CHECK (policy_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `effective_from` | `timestamptz(3) NOT NULL CHECK (isfinite(effective_from))` |
| `effective_until` | `timestamptz(3) CHECK (isfinite(effective_until))` |
| `replaces_id` | `uuid UNIQUE` |
| `revoked_at` | `timestamptz(3)` |
| `revoked_by_staff_id` | `uuid` |
| `revocation_reference` | `varchar(80) CHECK (revocation_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `authorized_by_staff_id` | `uuid NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,patient_id,encounter_id,id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,ingredient_id) REFERENCES hospitalflow_nutrition.ingredients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT dietary_restrictions_encounter_id_replaces_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,replaces_id) REFERENCES hospitalflow_nutrition.dietary_restrictions(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,authorized_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,revoked_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((kind='INGREDIENT')=(ingredient_id IS NOT NULL))`
- `CHECK ((kind='ALLERGEN')=(allergen_id IS NOT NULL))`
- `CHECK ((kind IN ('CATEGORY','TEXTURE'))=(policy_code IS NOT NULL))`
- `CHECK (effective_until IS NULL OR effective_from<effective_until)`
- `CHECK (num_nonnulls(revoked_at,revoked_by_staff_id,revocation_reference) IN (0,3))`
- `CHECK (revoked_at IS NULL OR revoked_at>=recorded_at)`
- `CREATE INDEX nutrition_restrictions_encounter_idx ON hospitalflow_nutrition.dietary_restrictions(hospital_id,encounter_id);`

### `food_sensitivities`

Identiteti i alergjisë ose intolerancës për pacient.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `allergen_id` | `uuid` |
| `kind` | `hospitalflow_nutrition.sensitivity_kind NOT NULL` |
| `created_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,patient_id,id)`
- `FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CREATE UNIQUE INDEX nutrition_unique_food_sensitivity ON hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,kind,allergen_id) WHERE allergen_id IS NOT NULL;`
- `CREATE UNIQUE INDEX nutrition_unique_unknown_sensitivity ON hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,kind) WHERE allergen_id IS NULL;`

### `sensitivity_evidence`

Raportet dhe vendimet klinike me burim dhe revizion.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `sensitivity_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `status` | `hospitalflow_nutrition.sensitivity_status NOT NULL` |
| `prior_id` | `uuid UNIQUE` |
| `source` | `hospitalflow_nutrition.actor_source NOT NULL` |
| `recorded_by_membership_id` | `uuid NOT NULL` |
| `recorded_by_staff_id` | `uuid` |
| `source_reference` | `varchar(80) CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,sensitivity_id,revision)`
- `UNIQUE (hospital_id,sensitivity_id,id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,patient_id,sensitivity_id) REFERENCES hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,sensitivity_id,prior_id) REFERENCES hospitalflow_nutrition.sensitivity_evidence(hospital_id,sensitivity_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((source='PATIENT')=(recorded_by_staff_id IS NULL))`
- `CHECK (source='CARE' OR source_reference IS NULL)`
- `CHECK ((revision=1)=(prior_id IS NULL))`
- `CHECK (status='REPORTED' OR (source='CARE' AND source_reference IS NOT NULL))`

### `meals`

Identiteti, aktivizimi dhe versioni i katalogut.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `active` | `boolean NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `meal_revisions`

Përbërja, kategoria, tekstura dhe plotësia.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `meal_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `display_name` | `varchar(120) NOT NULL CHECK (btrim(display_name)=display_name AND display_name<>'' AND display_name !~ '[[:cntrl:]]')` |
| `category_code` | `varchar(24) NOT NULL CHECK (category_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `texture_code` | `varchar(24) NOT NULL CHECK (texture_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `composition_complete` | `boolean NOT NULL` |
| `declarations_complete` | `boolean NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `published_by_staff_id` | `uuid NOT NULL` |
| `published_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `recorded_xid` | `varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,meal_id,revision)`
- `UNIQUE (hospital_id,meal_id,id)`
- `FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `meal_ingredients`

Përbërja historike me revizion të përbërësit.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `meal_revision_id` | `uuid NOT NULL` |
| `ingredient_id` | `uuid NOT NULL` |
| `ingredient_revision_id` | `uuid NOT NULL` |

- `PRIMARY KEY (hospital_id,meal_revision_id,ingredient_id)`
- `FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT meal_ingredients_ingredient_id_ingredient_revision_id_fk FOREIGN KEY (hospital_id,ingredient_id,ingredient_revision_id) REFERENCES hospitalflow_nutrition.ingredient_revisions(hospital_id,ingredient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `meal_allergens`

Deklaratat për vaktin e publikuar.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `meal_revision_id` | `uuid NOT NULL` |
| `allergen_id` | `uuid NOT NULL` |
| `declaration` | `hospitalflow_nutrition.declaration_status NOT NULL` |
| `source_reference` | `varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |

- `PRIMARY KEY (hospital_id,meal_revision_id,allergen_id)`
- `FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `meal_diets`

Përputhja me përkufizimet dietike.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `meal_revision_id` | `uuid NOT NULL` |
| `diet_id` | `uuid NOT NULL` |

- `PRIMARY KEY (hospital_id,meal_revision_id,diet_id)`
- `FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,diet_id) REFERENCES hospitalflow_nutrition.diet_definitions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `service_periods`

Periudha lokale me instanca absolute.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `service_date` | `date NOT NULL CHECK (isfinite(service_date))` |
| `period_code` | `varchar(20) NOT NULL CHECK (period_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,19}$')` |
| `hospital_timezone` | `varchar(64) NOT NULL` |
| `starts_at` | `timestamptz(3) NOT NULL CHECK (isfinite(starts_at))` |
| `ends_at` | `timestamptz(3) NOT NULL CHECK (isfinite(ends_at))` |
| `active` | `boolean NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `CONSTRAINT service_periods_service_date_period_code_uq UNIQUE (hospital_id,department_id,service_date,period_code)`
- `CONSTRAINT service_periods_period_code_id_uq UNIQUE (hospital_id,department_id,service_date,period_code,id)`
- `FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (starts_at<ends_at)`
- `CHECK ((starts_at AT TIME ZONE hospital_timezone)::date=service_date)`
- `CHECK ((ends_at AT TIME ZONE hospital_timezone)::date=service_date OR ends_at AT TIME ZONE hospital_timezone=(service_date+1)::timestamp)`
- `CREATE INDEX nutrition_periods_schedule_idx ON hospitalflow_nutrition.service_periods(hospital_id,department_id,starts_at);`

### `menu_offers`

Oferta, kapaciteti dhe projekcioni i angazhimit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `service_id` | `uuid NOT NULL` |
| `meal_id` | `uuid NOT NULL` |
| `capacity` | `integer NOT NULL CHECK (capacity>=0)` |
| `committed` | `integer NOT NULL DEFAULT 0 CHECK (committed>=0 AND committed<=capacity)` |
| `version` | `integer NOT NULL CHECK (version>0)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,service_id,meal_id)`
- `UNIQUE (hospital_id,service_id,meal_id,id)`
- `FOREIGN KEY (hospital_id,service_id) REFERENCES hospitalflow_nutrition.service_periods(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `menu_revisions`

Deklarata e versionuar e ofertës, kapacitetit dhe vaktit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `offer_id` | `uuid NOT NULL` |
| `service_id` | `uuid NOT NULL` |
| `meal_id` | `uuid NOT NULL` |
| `meal_revision_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `declared_capacity` | `integer NOT NULL CHECK (declared_capacity>=0)` |
| `active` | `boolean NOT NULL` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,offer_id,revision)`
- `UNIQUE (hospital_id,service_id,offer_id,id)`
- `FOREIGN KEY (hospital_id,service_id,meal_id,offer_id) REFERENCES hospitalflow_nutrition.menu_offers(hospital_id,service_id,meal_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,meal_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,meal_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `preferences`

Preferenca e pacientit në episod.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `meal_id` | `uuid NOT NULL` |
| `choice` | `hospitalflow_nutrition.preference_kind NOT NULL` |
| `recorded_by_membership_id` | `uuid NOT NULL` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,patient_id,encounter_id,id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `requests`

Zgjerimi Workflow dhe sloti i shërbimit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `service_id` | `uuid NOT NULL` |
| `service_date` | `date NOT NULL` |
| `period_code` | `varchar(20) NOT NULL` |
| `source_department_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `requester_membership_id` | `uuid NOT NULL` |
| `requester_staff_id` | `uuid` |
| `requester_source` | `hospitalflow_nutrition.actor_source NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `slot_released` | `boolean NOT NULL DEFAULT false` |
| `created_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,patient_id,encounter_id,service_id,id)`
- `UNIQUE (hospital_id,id,encounter_id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT requests_period_code_service_id_fk FOREIGN KEY (hospital_id,department_id,service_date,period_code,service_id) REFERENCES hospitalflow_nutrition.service_periods(hospital_id,department_id,service_date,period_code,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,requester_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,requester_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((requester_source='PATIENT')=(requester_staff_id IS NULL))`
- `CREATE UNIQUE INDEX nutrition_one_patient_service ON hospitalflow_nutrition.requests(hospital_id,patient_id,service_date,period_code) WHERE NOT slot_released;`
- `CREATE INDEX nutrition_requests_encounter_idx ON hospitalflow_nutrition.requests(hospital_id,encounter_id);`

### `selections`

Zgjedhja e versionuar me porcione, ofertë dhe autorizim.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `service_id` | `uuid NOT NULL` |
| `offer_id` | `uuid NOT NULL` |
| `menu_revision_id` | `uuid NOT NULL` |
| `authorization_id` | `uuid NOT NULL` |
| `preference_id` | `uuid` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `portions` | `integer NOT NULL CHECK (portions>0)` |
| `selected_by_membership_id` | `uuid NOT NULL` |
| `selected_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,request_id,revision)`
- `UNIQUE (hospital_id,request_id,id)`
- `UNIQUE (hospital_id,request_id,offer_id,id,portions)`
- `CONSTRAINT selections_service_id_request_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,service_id,request_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,patient_id,encounter_id,service_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT selections_offer_id_menu_revision_id_fk FOREIGN KEY (hospital_id,service_id,offer_id,menu_revision_id) REFERENCES hospitalflow_nutrition.menu_revisions(hospital_id,service_id,offer_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT selections_encounter_id_authorization_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,authorization_id) REFERENCES hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CONSTRAINT selections_encounter_id_preference_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,preference_id) REFERENCES hospitalflow_nutrition.preferences(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,selected_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `request_reviews`

Vendimi i rishikimit mbi zgjedhjen.

| Fusha | Përkufizimi |
| --- | --- |
| `selection_id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `approved` | `boolean NOT NULL` |
| `reason_code` | `hospitalflow_nutrition.eligibility_status` |
| `context_version` | `integer NOT NULL CHECK (context_version>=0)` |
| `reviewed_by_staff_id` | `uuid NOT NULL` |
| `reviewed_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `FOREIGN KEY (hospital_id,request_id,selection_id) REFERENCES hospitalflow_nutrition.selections(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (approved=(reason_code IS NULL))`
- `CHECK (reason_code IS DISTINCT FROM 'NO_KNOWN_CONFLICT')`

### `portion_reservations`

Angazhimi historik i sasisë së zgjedhur.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `offer_id` | `uuid NOT NULL` |
| `selection_id` | `uuid NOT NULL` |
| `portions` | `integer NOT NULL CHECK (portions>0)` |
| `state` | `hospitalflow_nutrition.portion_state NOT NULL DEFAULT 'HELD'` |
| `reserved_by_staff_id` | `uuid NOT NULL` |
| `reserved_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `ended_by_membership_id` | `uuid` |
| `ended_at` | `timestamptz(3)` |

- `CONSTRAINT portion_reservations_id_portions_uq UNIQUE (hospital_id,request_id,selection_id,id,portions)`
- `CONSTRAINT portion_reservations_selection_id_portions_fk FOREIGN KEY (hospital_id,request_id,offer_id,selection_id,portions) REFERENCES hospitalflow_nutrition.selections(hospital_id,request_id,offer_id,id,portions) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,ended_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((state='HELD')=(ended_at IS NULL))`
- `CHECK ((ended_at IS NULL)=(ended_by_membership_id IS NULL))`
- `CHECK (ended_at IS NULL OR ended_at>=reserved_at)`
- `CREATE UNIQUE INDEX nutrition_one_active_reservation ON hospitalflow_nutrition.portion_reservations(hospital_id,request_id) WHERE state='HELD';`
- `CREATE INDEX nutrition_portions_offer_idx ON hospitalflow_nutrition.portion_reservations(hospital_id,offer_id);`

### `preparations`

Evidencë e versionuar mbi rezervimin.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `selection_id` | `uuid NOT NULL` |
| `reservation_id` | `uuid NOT NULL` |
| `task_id` | `uuid NOT NULL` |
| `workflow_verification_id` | `uuid NOT NULL UNIQUE` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `portions` | `integer NOT NULL CHECK (portions>0)` |
| `context_version` | `integer NOT NULL CHECK (context_version>=0)` |
| `prepared_by_staff_id` | `uuid NOT NULL` |
| `prepared_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,request_id,revision)`
- `UNIQUE (hospital_id,request_id,id)`
- `CONSTRAINT preparations_id_workflow_verification_id_uq UNIQUE (hospital_id,request_id,id,workflow_verification_id)`
- `CONSTRAINT preparations_reservation_id_portions_fk FOREIGN KEY (hospital_id,request_id,selection_id,reservation_id,portions) REFERENCES hospitalflow_nutrition.portion_reservations(hospital_id,request_id,selection_id,id,portions) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,prepared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `preparation_verifications`

Vendim i pavarur i lidhur me Workflow.

| Fusha | Përkufizimi |
| --- | --- |
| `preparation_id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `workflow_verification_id` | `uuid NOT NULL UNIQUE` |
| `approved` | `boolean NOT NULL` |
| `rejection_reason` | `hospitalflow_nutrition.exception_reason` |
| `verified_by_staff_id` | `uuid NOT NULL` |
| `verified_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `CONSTRAINT preparation_verifications_preparation_id_approved_uq UNIQUE (hospital_id,request_id,preparation_id,approved)`
- `CONSTRAINT preparation_verifications_workflow_verification_id_fk FOREIGN KEY (hospital_id,request_id,preparation_id,workflow_verification_id) REFERENCES hospitalflow_nutrition.preparations(hospital_id,request_id,id,workflow_verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (approved=(rejection_reason IS NULL))`

### `issues`

Lëshim i provës së miratuar me destinacion.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL UNIQUE` |
| `preparation_id` | `uuid NOT NULL UNIQUE` |
| `approved` | `boolean NOT NULL DEFAULT true CHECK (approved)` |
| `encounter_id` | `uuid NOT NULL` |
| `care_location_id` | `uuid NOT NULL` |
| `room_id` | `uuid NOT NULL` |
| `issued_by_staff_id` | `uuid NOT NULL` |
| `issued_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,request_id,id)`
- `FOREIGN KEY (hospital_id,request_id,preparation_id,approved) REFERENCES hospitalflow_nutrition.preparation_verifications(hospital_id,request_id,preparation_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,encounter_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,encounter_id,care_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,issued_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `deliveries`

Evidencë e dorëzimit për lëshimin.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL UNIQUE` |
| `issue_id` | `uuid NOT NULL UNIQUE` |
| `reported_by_staff_id` | `uuid NOT NULL` |
| `reported_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,request_id,id)`
- `FOREIGN KEY (hospital_id,request_id,issue_id) REFERENCES hospitalflow_nutrition.issues(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reported_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `receipts`

Dëshmi e marrësit për pranim ose mospërputhje.

| Fusha | Përkufizimi |
| --- | --- |
| `delivery_id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `accepted` | `boolean NOT NULL` |
| `reported_portions` | `integer NOT NULL CHECK (reported_portions>=0)` |
| `source` | `hospitalflow_nutrition.actor_source NOT NULL` |
| `received_by_membership_id` | `uuid NOT NULL` |
| `received_by_staff_id` | `uuid` |
| `received_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `FOREIGN KEY (hospital_id,request_id,delivery_id) REFERENCES hospitalflow_nutrition.deliveries(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,received_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((source='PATIENT')=(received_by_staff_id IS NULL))`
- `CHECK (NOT accepted OR reported_portions>0)`

### `delivery_exceptions`

Përjashtimi, eskalimi dhe dispozicioni.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `issue_id` | `uuid` |
| `task_id` | `uuid NOT NULL` |
| `escalation_id` | `uuid NOT NULL UNIQUE` |
| `reason` | `hospitalflow_nutrition.exception_reason NOT NULL` |
| `reported_by_membership_id` | `uuid NOT NULL` |
| `reported_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `outcome` | `hospitalflow_nutrition.exception_outcome` |
| `resolution_reference` | `varchar(80) CHECK (resolution_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `resolved_by_staff_id` | `uuid` |
| `resolved_at` | `timestamptz(3)` |

- `FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,issue_id) REFERENCES hospitalflow_nutrition.issues(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,task_id,escalation_id) REFERENCES hospitalflow_workflow.task_escalations(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reported_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,resolved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (num_nonnulls(outcome,resolution_reference,resolved_by_staff_id,resolved_at) IN (0,4))`
- `CHECK (resolved_at IS NULL OR resolved_at>=reported_at)`
- `CREATE UNIQUE INDEX nutrition_one_open_exception ON hospitalflow_nutrition.delivery_exceptions(hospital_id,request_id) WHERE resolved_at IS NULL;`


## Kontratat ndërmjet domeneve

Rrjedhat e implementuara marrin identifikuesin e spitalit nga autoriteti i domenit dhe rifreskojnë kontekstin. Një kontratë e planifikuar kërkon kontroll të posaçëm të identitetit, spitalit dhe qëllimit. Një integrim vetëm-lexim përdor referencën dhe versionin e nevojshëm. Integrimet e shkëmbimit do të deduplikojnë mesazhet dhe do të mbajnë anomalitë e identitetit të pazgjidhura deri në rakordim.

| Domeni | Burimi, destinacioni dhe kufiri | Transaksioni, evidenca dhe kushtet e mbetura |
| --- | --- | --- |
| Patient and Staff Management | `patients`, `encounters`, stafi, ekipi dhe lidhja e llogarisë → Nutrition. Verifikohen spitali, pacienti, episodi dhe lejet. Identitetet ruhen si FK. | Përdoret bllokimi Care përpara kontekstit dhe kërkesës. Krijimi ndaj episodit të mbyllur refuzohet. Ngjarja e domenit mban vetëm identifikuesin e burimit dhe të kërkesës. |
| Doctor and Nurse Coordination | Ekipi aktiv → autorizimi dietik, raporti, kërkesa e asistuar dhe konfirmimi nga infermieri i kontekstit. | Të gjitha shkrimet mbeten te Nutrition me FK dhe audit. Identitetet e aktorëve dhe vendimet ndërpriten kur autoriteti revokohet. Aktiviteti klinik pas pranimit kërkon kontratë tjetër. |
| Hospital Organization | Departamenti, reparti, dhoma, shtrati dhe zona kohore → periudha, caktimi dhe destinacioni. | Topologjia e Care kontrollohet nën bllokim të rreshtit. Një destinacion i konfliktuar refuzohet dhe mund të eskalohet. Autoriteti organizativ nuk krijon leje klinike. |
| Shared Workflow Engine | Kërkesa, detyra, oferta, verifikimi dhe eskalimi → zgjerimi Nutrition. | Care → kontekst → Workflow → Nutrition. Audit dhe idempotencë në të njëjtin transaksion. Pamja dhe veprimet gjenerike nuk kalojnë për kërkesën Nutrition. Gjendja terminale kërkon evidencën përkatëse të dorëzimit ose anulimit. |
| Internal Patient Transport | Udhëtimi fizik aktiv → kontrolli i destinacionit. Room dhe bed mbeten burime Care. | Veprimet marrin bllokimin e episodit, rilexojnë kujdestarinë dhe refuzojnë dhomën e paqartë. Ngjarjet Nutrition mund të kërkojnë zgjidhje operative. Riorientimi dhe dërgimi në një shërbim të përkohshëm presin kontratë të aprovuar. |
| Appointment Management | Përdoren `time_input` dhe `utc_text`. Lidhja e ardhshme e një vizite do të përdorë vetëm episodin e verifikuar. | Asnjë mutacion takimi ose rezervim i bazuar në ID të vizitës. Kontrata e ardhshme kërkon autoritet të posaçëm dhe idempotencë të referencës. |
| Laboratory Coordination | `read_released` dhe versioni i lëshuar mbeten te Laboratori. Nutrition përdor vetëm kontekstin e regjistruar të vet. | Asnjë grant Nutrition mbi rezultatet. Një lexim i miratuar më vonë duhet të lidhë spitalin, episodin, qëllimin dhe versionin e saktë, pa prekur stokun ose kërkesën automatikisht. |
| Radiology Coordination | Raporti i lëshuar dhe versioni autoritativ mbeten te Radiology. Për përdorim të ardhshëm parashikohet vetëm referencë e autorizuar. | Pa lexim të draftit, krijim automatik diete ose shkrim në Radiology. Dështimi në autorizim mban kufirin ekzistues. |
| Pharmacy Coordination | Regjistri i stokut dhe lëshimi i barnave i përkasin Pharmacy. Ndjeshmëria ushqimore ruan provën e marrë dhe identitetin lokal. | Pa shkëmbim automatik të ndjeshmërive. Kontrata e ardhshme duhet të lidhë pacientin dhe tenant-in, të ndajë evidencën ushqimore nga ajo medikamentoze, të ruajë statusin dhe provenance e çdo burimi dhe të deduplikojë njoftimet. |
| Cleaning and Hygiene | Evidenca e pastrimit mbetet në domenin e higjienës. Integrimi i ardhshëm mund të lidhë aktin operativ me një provë të autorizuar sanitare. | Pa ndërthurje të porosisë me njoftimet e pastrimit. Integrimi kërkon referencë të saktë të vendit dhe evidencës, pa të dhëna pacienti, si dhe rend të miratuar bllokimi. |
| Equipment and Maintenance | Regjistri i aseteve dhe rezervimi ekskluziv mbeten kanonikë. Angazhimi i porcioneve është sinjal më vete. | Pa bllokim ose shkrim te asetet nga Nutrition. Një aktivitet i autorizuar më vonë mund të përdorë portën e pajisjes dhe ID-në e punës, me konflikt të trajtuar nga domeni pronar. |
| Ambulance dhe Emergency Coordination | Kujdestaria dhe rasti burimor vijnë nga domeni i emergjencës. Përdorimi i ardhshëm do të kërkojë transferim të verifikuar në episod. | Pa qasje automatike te porositë, dieta ose alergjitë. Shkëmbimi i ardhshëm kërkon autoritet spitalor, minimizim, event të versionuar, deduplikim dhe trajtim të identiteteve të pakonfirmuara. |
| Notifications and Audit | Ngjarjet e autorizuara dhe outbox-i version 1 → publikues i planifikuar. | Shkrimi është atomik me kërkesën ose evidencën. Riprovimi deduplikohet nga `event_id`. Rileximi bëhet me leje të objektit. Mesazhet mbeten pending deri në një publikues të autorizuar. |

### Kontrata e ardhshme për alergjitë dhe ndërveprimin

Një shërbim klinik i përbashkët duhet të caktojë një identitet autoritativ të lidhur me pacientin dhe tenant-in, të ruajë dallimin ushqim/bar, identifikuesit burimorë, çelësin e dokumentit, versionin, statusin, autorin dhe konfliktet aktive. Çdo risjellje duhet të rakordojë identitetin, terminologjinë dhe provenance përpara se të ndryshojë evidencën. Rrjedha e Nutrition merr vendimin vetëm nga provat e autorizuara. Vlerësimi i ndërveprimeve ushqim-bar dhe i reaksioneve të kryqëzuara pret specifikim të posaçëm.

HL7 FHIR R4 përshkruan një burim për kërkesa ushqimore dhe një burim për evidencën klinike të alergjive e intolerancave. Këto shërbejnë për planifikimin e një harte të versionuar të autorizimit dietik, statusit, terminologjisë dhe provenance. Hyrja e ardhshme duhet të deduplifikojë `(hospital, source_system, message_id)`, të lidhë burimet me pacientin dhe episodin e verifikuar, dhe të regjistrojë gabimet për rakordim. Kontrata aktuale e Nutrition nuk ka endpoint ose profil FHIR të implementuar. [NutritionOrder](https://hl7.org/fhir/R4/nutritionorder.html) · [AllergyIntolerance](https://hl7.org/fhir/R4/allergyintolerance.html).

## Gjurmueshmëria NT-01 deri NT-12

Kolona e provës i referohet suite-s PostgreSQL. Endpoint-et backend, ndërfaqet mobile dhe integrimet e jashtme mbeten kontrata të planifikuara sipas rreshtit.

| ID | Entiteti, operacioni dhe autorizimi | Pranimi i verifikuar dhe varësia e ardhshme |
| --- | --- | --- |
| NT-01 — Katalogu | `meal_revisions`, `meal_ingredients`, `menu_revisions`. `read_catalog`, `read_meal` me `catalog.read`. | Revizioni i saktë ruhet, përbërësit ndërspitalorë dhe mutacionet e paautorizuara refuzohen. Backend/UI e projektimit të katalogut dhe burimet reale kërkojnë punë më vete. |
| NT-02 — Kufizimet | `dietary_authorizations`, `dietary_restrictions` dhe `sensitivity_evidence`. Mjeku i autorizuar përdor `authorize_diet`, `record_restriction` dhe vendimet klinike. | Teste për intervalet, specializimin, vetëautorizimin, raportin e pacientit dhe historikun e revokimit. Backend për aprovim dhe UI me burimin e vendimit. |
| NT-03 — Kërkesa | `requests`, `selections` dhe Workflow. `create_request` nga pacienti i lidhur ose Care. | Pacienti, episodi dhe spitali verifikohen. Duplikati, riprovimi dhe porosia e asistuar testohen. Formulari dhe kontratat mobile presin implementim. |
| NT-04 — Përzgjedhshmëria | Oferta, dieta, kufizimet, evidenca ushqimore dhe përbërja. `evaluate_offer` dhe kontrollet transaksionale. | Skadimi, alergjia e raportuar, kontestimi, kontakti i deklaruar, preferenca dhe informacioni i munguar testohen. Planifikohet endpoint me shpjegim të minimizuar. |
| NT-05 — Caktimi | Workflow `task_assignments` me `assign_task` dhe `respond_assignment`. | Testohen caktimi lokal, stafi joaktiv, vetëcaktimi, departamenti i gabuar dhe pranimi. Inbox dhe veprimet mobile presin integrim. |
| NT-06 — Përgatitja | `portion_reservations` dhe `preparations`. Punonjësi i pranuar përdor `prepare_meal`. | Testohen sasia, versioni, rezervimi, konteksti klinik dhe korrigjimi. UI për evidencën dhe verifikimi fizik janë të shtyrë. |
| NT-07 — Verifikimi | `preparation_verifications` me Workflow. `verify_preparation` kërkon aktor të dytë. | Testet provojnë refuzimin, provën e ndryshuar dhe konfliktin me modifikimin. Backend/UI e vendimit dhe politika profesionale kërkojnë punë shtesë. |
| NT-08 — Dorëzimi | `issues` dhe `deliveries`. `issue_meal` dhe `record_delivery` nga i caktuari. | Testohen dhoma e gabuar, udhëtimi i përkohshëm, ndryshimet dietike dhe të alergjisë dhe përsëritja. Rruga fizike dhe UI e dorëzimit mbeten të shtyra. |
| NT-09 — Pranimi | `receipts` me `confirm_delivery` nga pacienti i lidhur ose infermieri i ekipit. | Testet provojnë marrësin, sasinë, pranimin dyfish dhe mospërputhjen. Regjistrimi i konsumit është kontratë më vete. |
| NT-10 — Përjashtimi | `delivery_exceptions` dhe eskalimi Workflow. `report_exception` dhe `resolve_exception`. | Testohen përshkallëzimi, vendimi i pavarur dhe kapaciteti i ruajtur. Publikuesi dhe workflow fizik presin miratim. |
| NT-11 — Ndryshimi ose anulimi | `selections`, rezervimi dhe evidenca e kujdestarisë. Pacienti/Care përdor `modify_request` ose `cancel_request`. | Testohen dështimi që ruan rezervimin, rivlerësimi dhe konkurrenca me përgatitjen e dorëzimin. UI e zëvendësimit dhe rikuperimi fizik mbeten të shtyra. |
| NT-12 — Historiku | `read_request`, `read_history`, `read_diets` dhe `read_sensitivities` me role dhe kontekst. | Testet verifikojnë ruajtjen pas mbylljes, mungesën e qasjes ndërspitalore dhe ndalimin e ndërhyrjes në evidencë. Eksportimi dhe përdorimi offline mbeten të shtyra. |

## Regjistri i kërkesave të shtyra

- **Klinike.** Përkufizime terapeutike të miratuara, verifikimi i kualifikimeve, rakordimi klinik i alergjive ushqimore dhe medikamentoze, vlerësimi i adekuatësisë, përshkrimi i kalorive e nutrientëve, vlerësimi i gëlltitjes, ushqyerja enterale dhe parenterale dhe procedurat e miratuara të agjërimit.
- **Të dhënat dhe puna fizike.** Burime të validuara për përbërësit, deklaratat e alergjenëve dhe informacionin ushqimor të prodhuesit. Kontrollet fizike të kontaktit të kryqëzuar, certifikimi, kuzhina reale, monitorimi i temperaturës dhe identifikimi fizik i vaktit kërkojnë prova të veçanta.
- **Inventari dhe kujdestaria.** Inventari i përbërësve, prokurimi, furnitorët, qeverisja e mbetjeve dhe dispozicioni fizik, rikuperimi i përgatitjes aktive, zëvendësimet dhe konsumimi real.
- **Integrimet.** Gjenerimi i menuve dhe orareve, sistemi i jashtëm i ushqyerjes, mesazhet reale, endpoint-et e Nutrition, UI mobile, sinkronizimi offline dhe verifikimi operacional. Dokumentet historike ruajnë backlog-un e paketave të tyre.
- **Bllokime të qëllimshme.** Konteksti i panjohur, destinacioni i paqartë, përgatitja me provë të vjetruar dhe mospërputhja mbeten të pazgjidhura deri në autoritetin dhe evidencën përkatëse. Testet sintetike mbulojnë integritetin e të dhënave dhe sjelljen transaksionale.

P02.10.07 përmbyll bazën e databazës për shërbimet shtesë të P02.10. Modulet e pastrimit, transportit, pajisjeve, laboratorit, radiologjisë dhe farmacisë mbajnë autoritetin e tyre. P02.11 kërkon miratim të veçantë për publikuesin, politikën tenant dhe marrës, deduplikimin, korrelacionin, riprovimet, autorizimin e rileximit dhe pranimin operacional. P02.12 mbetet baza e planifikimit për integrimin e plotë.


## Hyrjet e runtime-it dhe ngjarjet

| Funksioni | Argumentet SQL sipas rendit |
| --- | --- |
| `configure_policy` | `uuid, uuid, uuid` |
| `configure_allergen` | `uuid, text, text, text, uuid` |
| `configure_ingredient` | `uuid, text, uuid` |
| `publish_ingredient` | `uuid, uuid, text, boolean, text, jsonb, integer, uuid` |
| `configure_diet` | `uuid, text, text, text, uuid` |
| `configure_meal` | `uuid, text, boolean, integer, uuid` |
| `publish_meal` | `uuid, uuid, text, text, text, boolean, boolean, text, uuid[], uuid[], jsonb, integer, uuid` |
| `configure_period` | `uuid, uuid, date, text, text, text, boolean, integer, uuid` |
| `configure_offer` | `uuid, uuid, uuid, integer, boolean, integer, uuid` |
| `authorize_diet` | `uuid, uuid, uuid, uuid, text, text, integer, uuid` |
| `record_restriction` | `uuid, uuid, uuid, restriction_kind, uuid, uuid, text, text, text, uuid, text, integer, uuid` |
| `revoke_restriction` | `uuid, uuid, uuid, uuid, text, integer, uuid` |
| `report_sensitivity` | `uuid, uuid, uuid, uuid, sensitivity_kind, actor_source, text, uuid` |
| `decide_sensitivity` | `uuid, uuid, uuid, uuid, sensitivity_status, text, integer, uuid` |
| `record_preference` | `uuid, uuid, uuid, uuid, preference_kind, uuid` |
| `create_request` | `uuid, uuid, uuid, uuid, integer, uuid, actor_source, uuid` |
| `review_request` | `uuid, uuid, boolean, eligibility_status, integer, uuid` |
| `modify_request` | `uuid, uuid, uuid, integer, uuid, actor_source, integer, uuid` |
| `assign_task` | `uuid, uuid, uuid, boolean, integer, uuid` |
| `respond_assignment` | `uuid, uuid, uuid, boolean, integer, uuid` |
| `reserve_portions` | `uuid, uuid, integer, uuid` |
| `release_portions` | `uuid, uuid, integer, uuid` |
| `prepare_meal` | `uuid, uuid, uuid, integer, integer, uuid` |
| `verify_preparation` | `uuid, uuid, uuid, boolean, exception_reason, integer, uuid` |
| `issue_meal` | `uuid, uuid, uuid, integer, uuid, integer, uuid` |
| `record_delivery` | `uuid, uuid, uuid, uuid, integer, uuid` |
| `confirm_delivery` | `uuid, uuid, uuid, boolean, integer, actor_source, integer, uuid` |
| `report_exception` | `uuid, uuid, exception_reason, boolean, integer, uuid` |
| `resolve_exception` | `uuid, uuid, uuid, exception_outcome, text, integer, uuid` |
| `cancel_request` | `uuid, uuid, actor_source, integer, uuid` |
| `complete_request` | `uuid, uuid, integer, uuid` |
| `read_catalog` | `uuid, uuid, date, integer` |
| `evaluate_offer` | `uuid, uuid, uuid, uuid` |
| `read_meal` | `uuid, uuid` |
| `read_diets` | `uuid, uuid, uuid, integer` |
| `read_sensitivities` | `uuid, uuid, uuid, integer` |
| `read_restrictions` | `uuid, uuid, uuid, integer` |
| `read_request` | `uuid, uuid` |
| `read_history` | `uuid, uuid, integer, integer` |
| `read_capacity` | `uuid, uuid` |

Tipat enum në nënshkrim janë në `hospitalflow_nutrition`. Lista e saktë e granteve dhe e tipave të hyrjes ruhet në migrim.

| Konteksti | Llojet e ngjarjeve |
| --- | --- |
| `clinical` | `nutrition.clinical.diet_authorized`, `nutrition.clinical.preference_recorded`, `nutrition.clinical.restriction_recorded`, `nutrition.clinical.restriction_revoked`, `nutrition.clinical.sensitivity_decided`, `nutrition.clinical.sensitivity_reported` |
| `config` | `nutrition.config.allergen`, `nutrition.config.diet`, `nutrition.config.ingredient`, `nutrition.config.ingredient_revision`, `nutrition.config.meal`, `nutrition.config.meal_revision`, `nutrition.config.offer_revision`, `nutrition.config.period`, `nutrition.config.policy` |
| `delivery` | `nutrition.delivery.exception_reported`, `nutrition.delivery.exception_resolved` |
| `meal` | `nutrition.meal.delivery_reported`, `nutrition.meal.issued`, `nutrition.meal.prepared`, `nutrition.meal.receipt_disputed`, `nutrition.meal.received`, `nutrition.meal.rejected`, `nutrition.meal.verified` |
| `portions` | `nutrition.portions.released`, `nutrition.portions.reserved` |
| `request` | `nutrition.request.cancel_pending`, `nutrition.request.cancelled`, `nutrition.request.completed`, `nutrition.request.context_changed`, `nutrition.request.created`, `nutrition.request.modified`, `nutrition.request.reviewed` |
| `task` | `nutrition.task.accepted`, `nutrition.task.assigned`, `nutrition.task.declined` |


## Migrimet dhe versionet historike

Vendosja nga zero në fixture krijoi 16 migrime dhe krahasimi Prisma i skemës doli pa diferencë. Vendosja inkrementale nisi nga 15 migrime mbi një fixture me lëvizje sintetike të regjistruara nga hyrja e Pharmacy, bilanc, rezervim kohor radiologjik dhe historik inspektimi, kërkesë radiologjike dhe porosi laboratorike. Evidenca ruajti identifikuesit dhe rreshtat. Përsëritja nuk gjeti migrime në pritje. SHA-256 e migrimit të Pharmacy dhe 14 të tjerat përputhen me regjistrin paraprak.

| Migrimi | SHA-256 |
| --- | --- |
| `20261130110000_create_hospital_foundation` | `abbaa7da90db1db300f6ce137b07e6fe624c71ce036b8638913cb48910b0f897` |
| `20261130120000_create_identity_authorization` | `62f8fec69e3f83dbb06f7e5106267fa83a63b46c7af562ab5cc8e88157a90178` |
| `20261130130000_create_hospital_organization` | `d88930be48b785a601c4cc238d381f11a034a007de4f23eda7469b81b484f37e` |
| `20261130140000_create_patient_staff_foundation` | `3b2d09d7192fb4ffb4b24c0ece4a89831e9c13d10043814098c4545c991a95c6` |
| `20261130150000_create_shared_workflow` | `607ce3b0c48e98705bef65e9108e73599c823ad925d78a997289abf2732716d5` |
| `20261130160000_create_clinical_coordination` | `7f55c875e7182d6bfbfe7f99f8413d62b29edc0f2dd29f39e8c53fb4b79355b9` |
| `20261130170000_create_appointment_scheduling` | `8d2c85953122ee3e665284bab4fbcffcf6bc00ac3fe2fd892c09196043203e36` |
| `20261130180000_create_ambulance_foundation` | `963fd8f2c584b41a95bcdf9ab754f348be5680bd048d924bae596ae88630638f` |
| `20261201190000_create_emergency_coordination` | `093e6339cddc0082fa40fcd34d8f48db376e956f79b071ae5b1081a26f555843` |
| `20261202100000_create_cleaning_and_hygiene` | `cde42f9ffd58caa5f27984436c21d95c91ae4e6a1186740f0db9d466195fe75d` |
| `20261202110000_create_internal_patient_transport` | `4f3ba9f556c4b0c38776817453fa99b86cc16d961e4c7fff78c4dc06a57b4cb2` |
| `20261202120000_create_equipment_and_maintenance` | `d1610be25b1ffe94ce4b505f67e94cab4554c6529fcf1721c926a889bde8410b` |
| `20261202130000_create_laboratory_coordination` | `9c1490789eb5808b1e9fa3444763135a7c9ceaba5b110f138729b586fffb84c1` |
| `20261202140000_create_radiology_and_temporal_reservations` | `9bf75cd5ec5ce403bb0d77a1b78aabee0bf900bc9c48841847273c675977c54f` |
| `20261204110000_create_pharmacy_inventory` | `856046922fc9a497f6bf3589c2bb5ac12711fbe5350f4f90576c0b3a8600d777` |
| `20261204120000_create_nutrition_services` | `597ac5b7271e6c98b305c6cc556880ab227e9243f850984d034940e72ff26f64` |

## Regjistri i validimit më 4 dhjetor 2026

Përdoren PostgreSQL 18.0 në loopback, Node.js 24.22.1, npm 11.19.1, Prisma CLI, Client dhe Adapter PG 7.10.1. Katalogu shfaqi **222 tabela domeni**, **23 role**, **316 leje**, **693 lidhje rol–leje** dhe **40 funksione Nutrition të lejuara për runtime**. Skema Nutrition shton 30 tabela, 10 enum dhe 30 politika RLS. Provat e autorizimit përdorin role pa privilegjet e pronarit. Granti i përkohshëm i tabelës u dha vetëm në fixture. RLS vazhdoi të mohonte qasjen.

| Komanda e ekzekutuar | Kodi | Prova |
| --- | ---: | --- |
| `node node_modules/prisma/build/index.js format` dhe `npm.cmd run prisma:validate` | 0 / 0 | Skema e formatuar dhe e vlefshme. |
| `npm run prisma:generate` në prebuild, pretest, pretest:e2e dhe pretest:db | 0 | Prisma Client 7.10.1 i gjeneruar me modelet Nutrition. |
| `npm.cmd run build` | 0 | Ndërtimi NestJS. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh mbi `src/` dhe `test/`. |
| `node node_modules/typescript/bin/tsc --noEmit` në backend dhe mobile | 0 / 0 | Kontrollet TypeScript kaluan. |
| `npm.cmd test` | 0 | 20 raste unitare. |
| `npm.cmd run test:e2e` | 0 | 5 raste HTTP E2E të izoluara. |
| `npm.cmd run test:db -- test/database/hospital.db-spec.ts` | 0 | 23 raste, instalimi i pastër dhe krahasimi i skemës. |
| `prisma migrate deploy --config <fixture>`, `prisma migrate deploy` dhe përsëritje | 0 | Vendosja vetëm në PostgreSQL 18 të izoluar, 15 + 1 në fixture Nutrition dhe përsëritje pa ndryshime. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Skema e vendosur korrespondon me Prisma. Katalogu i PostgreSQL kontrollon veçmas constraint-et, RLS, trigger-at dhe ACL-të. |
| `Get-FileHash -Algorithm SHA256` | 0 | Të 15 checksum-et historike përputhen me dokumentacionin e P02.10.06 dhe me vendosjen inkrementale. |
| `npm.cmd run prepare:runtime -- <dosje e përkohshme>`, `npm.cmd ci --omit=dev --no-audit --no-fund` dhe `node --input-type=module` | 0 / 0 / 0 | U ngarkuan modelet Nutrition dhe Prisma adapter pa mjetet dev. `/health` ktheu 200 dhe `/health/ready` ktheu 503 me databazën qëllimisht të paarritshme në loopback. |
| `npm.cmd audit --json` dhe `npm.cmd audit --omit=dev --json` | 0 / 0 | 0 gjetje në të dy auditimet nga regjistri zyrtar npm. |

### Dështimet e vërejtura dhe korrigjimet

| Prova fillestare | Korrigjimi |
| --- | --- |
| Formati i parë Prisma doli 1 me `P1012` për përplasje emrash të shkurtuar dhe kardinalitet në marrëdhëniet Prisma. | FK-të dhe çelësat e gjatë morën emra të shprehur. Metadata relacionale u harmonizua me çelësat realë të PostgreSQL. Formati, gjenerimi dhe diff pasues dolën 0. |
| Suite e parë Nutrition doli 1 në përgatitjen e fixture me nënshkrimin e gabuar të `hospitalflow_equipment.relocate`. 31 raste u anashkaluan nga Vitest gjatë atij ekzekutimi. | Fixture përdor të nëntë argumentet e kontratës ekzistuese. |
| Regresioni fillestar PostgreSQL doli 1 me 368 kalime e 2 dështime. Dy pyetje të katalogut numëronin vetëm skemat deri te Pharmacy, ndërsa pritshmëria përfshinte Nutrition. | Pyetjet e Appointment dhe Coordination përfshijnë skemën e re. Kontrollet ruajnë pritshmërinë e saktë prej 222 tabelash. |
| Run-i pasues Nutrition doli 1 me 30 kalime dhe 1 dështim. Testi i katalogut priste vetëm ofertën e rastit, ndërsa leximi sipas departamentit dhe datës përfshinte edhe ofertat e rasteve paraprake. | Testi verifikon ofertën sipas ID-së dhe kontrollon revizionin, kapacitetin dhe sasitë e sakta. |

### Skedarët

- Të rinj. `backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql`, `backend/test/database/nutrition.db-spec.ts`, `docs/architecture/nutrition-services.md`.
- Të përditësuar. `backend/prisma/schema.prisma`, `backend/prisma/migrations/README.md`, `backend/test/database/postgres-fixture.ts`, `docs/architecture/overview.md` dhe §32 i `AGENTS.md`.
- Inventari i migrimeve dhe katalogu i pritur u përditësuan në testet `hospital`, `care`, `workflow`, `coordination`, `appointment`, `ambulance`, `emergency`, `cleaning`, `transport`, `equipment`, `laboratory`, `radiology` dhe `pharmacy`. Testet ekzistuese ruajnë skenarët dhe kufizimet e tyre funksionale.

### Ekzekutimi përfundimtar

`npm.cmd run test:db -- --reporter=default --reporter=json "--outputFile.json=<raport i përkohshëm>"` doli me kod **0**. Kaluan **403/403** raste PostgreSQL në **16** skedarë, përfshirë 370 raste të mëparshme dhe 33 të Nutrition. Testet unitare dhe E2E shtojnë 20 dhe 5 raste. Totali i këtij validimi është **428 kalime, 0 dështime dhe 0 raste të anashkaluara**. Të 395 rastet e inventarit paraprak kaluan.

Suite PostgreSQL zgjati **359,48 s**. Përgatitja e fixture Nutrition mori **52,976 s**, përfshirë **1,664 s** për migrimin inkremental. Shuma e kohëve të 33 rasteve Nutrition ishte **6,103 s**. Koha e plotë përfshin proceset Prisma, përgatitjen e instancave, paralelizmin dhe pastrimin e fixture-ve. Matja e performancës në prodhim kërkon një mjedis të veçantë.

| Fusha | Rezultati |
| --- | --- |
| Integriteti dietik dhe provenance | Intervalet nuk mbivendosen. Aktorët jashtë kujdesit ose specializimit refuzohen. Raporti, verifikimi, kontestimi dhe zgjidhja mbeten prova të veçanta. |
| Kapaciteti dhe menuja | Vetëm një rezervim mund të zërë angazhimin e fundit. Ulja e kapacitetit, zëvendësimi i dështuar dhe publikimi konkurrues ruajtën sasinë e angazhuar dhe versionin e zgjedhur. |
| Alergjia, kufizimi dhe dorëzimi | Kontrollet serializuan ndryshimin e kontekstit me përgatitjen dhe dorëzimin. Snapshot-i `REPEATABLE READ` që i parapriu alergjisë u refuzua me `40001`. Kur përgatitja ose lëshimi mbeti pezull, provat dhe porcionet u ruajtën. |
| Kujdestaria dhe destinacioni | U refuzuan dhoma e gabuar dhe lëvizja aktive e Transport. Riprovimi i lëshimit, dorëzimit ose pranimit ktheu të njëjtën evidencë pa regjistrim të dytë. Mospërputhja ruajti eskalimin deri në dispozicionin e pavarur. |
| Izolimi dhe rollback | U provuan izolimi ndërspitalor, identiteti i pool-it, RLS, mohimi i qasjes klinike, ndalimi i rrugicave gjenerike dhe ACL-të e auditit. Dështimet provuese hoqën së bashku kërkesën, Workflow, angazhimin, auditin, outbox-in dhe retry key sipas skenarit. |

`git diff --check` dhe `git status --short --branch` dolën me kod **0**. Dega e punës mbeti `feature/hospitalflow-one-architecture` dhe u ruajtën ndryshimet lokale. PostgreSQL dhe testet HTTP përdorën vetëm loopback dhe të dhëna sintetike. Integrimi ekzistues i Supabase, skemat e menaxhuara dhe `public.kerkesat_pastrimit` mbetën jashtë migrimeve dhe testimit.
