# P02.10.06 — Koordinimi i farmacisë dhe integriteti i inventarit

## Fushëveprimi

Miratimi i P02.10.06 mbulon bazën PostgreSQL dhe Prisma, funksionet transaksionale, autorizimin, migrimin dhe testet sintetike. Kërkimi në specifikimet e projektit nuk gjeti një katalog të miratuar farmacie që t’i paraprinte kësaj pakete. PH-01 deri në PH-13 vijnë nga propozimi i paketës dhe përdoren për gjurmueshmërinë e databazës. Politikat konservatore të marra për këtë implementim janë një verifikues i dytë për çdo përgatitje, FEFO me rend të fiksuar, moslëshimi nga stoku i pjesshëm, skadimi në fillim të datës lokale dhe karantina pa rikthim automatik në stokun e zakonshëm.

Modeli përfaqëson porosinë operacionale që krijon një mjek i autorizuar me kontekst aktiv. Sasia përfaqëson njësi stoku. Administrimi, doza, përqendrimi, receta klinike dhe vlefshmëria ligjore kërkojnë kontrata të veçanta. Regjistrimi i përgatitjes, lëshimit, pranimit, kthimit dhe asgjësimit mban evidencën e deklaruar nga aktori i autorizuar. Verifikimi fizik, klinik dhe rregullator mbetet i shtyrë.

## Burimet autoritative

| Koncepti | Burimi |
| --- | --- |
| Spitali dhe zona kohore | `hospitalflow.hospitals` |
| Departamenti, reparti, dhoma dhe lidhjet hapësinore | `hospitalflow_org` |
| Identiteti i verifikuar, profili, anëtarësia, rolet dhe lejet | Supabase Auth për identitetin. `hospitalflow_iam` për autorizimin spitalor. Backend-i vendos subjektin vetëm për transaksionin në `DatabaseService.transactionAs`. |
| Pacienti, episodi, personeli, ekipi klinik dhe specializimi | `hospitalflow_care` |
| Kërkesa dhe detyrat operacionale | `hospitalflow_workflow.service_requests` me kategorinë `PHARMACY_REQUEST`, caktimet, varësitë, eskalimet, verifikimet, auditin, outbox-in dhe idempotencën ekzistuese |
| Produkti, loti, gjendja e stokut, përgatitja dhe kujdestaria | `hospitalflow_pharmacy` |
| Pajisja fizike dhe zënia kohore | `hospitalflow_equipment`. Rezervimet e farmacisë përdorin sasi për batch dhe vendndodhje. |

## Katalogu dhe identiteti

Kodi i produktit është unik për spital. Identiteti bazë ruan njësinë, formën, etiketën e fuqisë dhe referencën e përbërësit, kur kjo jepet. Një identitet i ndryshëm kërkon një produkt tjetër. Publikimi ruan rishikime të pandryshueshme me numër rritës, emër, burim, referencë të lejuar dhe specializim aktiv. Kërkesa e re përdor rishikimin më të fundit të produktit aktiv. Artikujt, lotet, konvertimet dhe lëvizjet e mëparshme mbajnë versionin përkatës. Përzgjedhja e stokut lidh rishikimin e saktë. Politikat për migrimin e stokut ndërmjet rishikimeve, ekuivalencën dhe zëvendësimin klinik kërkojnë miratim të veçantë.

Sasitë autoritative ruhen në `numeric(24,6)`. Hyrjet dhe projeksionet e sasive përdorin tekst decimal. Njësitë kanë 0 deri 6 shifra pas presjes. Njësia bazë përdoret drejtpërdrejt. Njësitë `PACKAGE` dhe `DISPENSING` kanë faktor pozitiv të shprehur në njësi bazë për rishikim. Konvertimi pranohet vetëm kur rezultati përputhet saktë me saktësinë e njësisë bazë dhe kufirin e magazinimit. Çdo transaksion ruan njësinë, sasinë hyrëse, njësinë bazë dhe konvertimin që zbatohej. Fuqia ruhet si etiketë katalogu. Politikat klinike të dozimit dhe të përqendrimit mbeten të veçanta. [Dokumentacioni PostgreSQL 18 për tipat numerikë](https://www.postgresql.org/docs/18/datatype-numeric.html).

## Vendndodhja, loti dhe disponueshmëria

Vendndodhja i përket një departamenti aktiv të spitalit, mund të lidhet me dhomë të caktuar për atë departament dhe ka kod unik për spital. Llojet janë `ORDINARY` dhe `QUARANTINE`. Një lot i emërtuar është unik për produkt brenda spitalit, me rishikim dhe origjinë të fiksuar. Data `expires_on` është e plotë. Kur jepet, loti humb përzgjedhshmërinë e zakonshme në fillim të asaj date në zonën IANA të spitalit (`expires_on <= local_today`). Mungesa e datës shënohet me `NULL` dhe lejon vetëm pranim në karantinë. Ora e projektuar në histori del në UTC. Data e skadimit mbetet datë lokale. Saktësia e etiketimit dhe kushtet e ruajtjes fizike mbeten çështje të veçanta.

`read_availability` jep sasinë fizike të regjistruar, sasinë e përzgjedhshme, sasinë e rezervuar dhe sasinë e disponueshme për lot dhe vendndodhje. Klasifikimi shfaq arsyen mbizotëruese, me rend `RECALLED`, `QUARANTINED`, `UNKNOWN_EXPIRY`, `EXPIRED`, `RESTRICTED`, `COUNT_PENDING`, `LOCATION_UNAVAILABLE`, `ELIGIBLE`. Historiku i kufizimeve dhe data e lotit japin hollësitë e kushteve që bashkëjetojnë. Gjendja e përzgjedhshme është zero në secilin rast bllokues. Për stokun e pranueshëm, disponueshmëria është `on_hand - reserved`. Caktimi e rivlerëson gjendjen nën bllokim.

FEFO (skadimi më i afërt i pari) është rendi fiks `expires_on, batch.id` brenda vendndodhjes dhe rishikimit të kërkuar. Loti skanon vetëm njësinë bazë të rishikimit përkatës. Rezervimet janë segmente pozitive të pandryshueshme deri në `RELEASED` ose `ISSUED`. Mund të kombinohen lote dhe vendndodhje të departamentit në transaksione të mëvonshme. Me `allow_partial=false` një mungesë anulon të gjitha segmentet e thirrjes. Me `true` mbahet të paktën një sasi pozitive dhe gjendja e artikullit shfaq mungesën. Përgatitja dhe lëshimi kërkojnë sasinë e plotë të miratuar. Segmentet e përfunduara ruhen dhe një kërkesë mund të mbyllet me disa artikuj të pranuar dhe disa me anulim të shprehur.

## Regjistri dhe ruajtja e stokut

`stock_transactions` dhe `stock_entries` janë regjistri autoritativ me aktor, kohë, referencë dhe kontekst. `stock_balances` është projekcioni i transaksioneve fizike dhe rezervimeve aktive. Çelësi `(hospital_id,batch_id,location_id)` fikson identitetin. Vetëm trigger-at për lëvizjen dhe rezervimin shkruajnë në projekcion. Invarianti është `on_hand >= reserved >= 0`. `verify_inventory` kontrollon barazinë e stokut fizik me shumën e hyrjeve të regjistrit dhe të rezervuarën me shumën e rezervimeve aktive.

| Lëvizja | Efekti dhe dëshmia |
| --- | --- |
| Pranim stoku | Një hyrje pozitive me lot të regjistruar, njësinë e kontrolluar dhe referencën kur jepet. Loti i bllokuar pranohet vetëm në karantinë. |
| Transferim | Një debit dhe një kredit me madhësi, lot e konvertim identik në vendndodhje të ndryshme të të njëjtit spital. Sasia e rezervuar mbrohet. Destinacioni i zakonshëm kërkon stok të përzgjedhshëm. Karantina mund të jetë destinacion i një transferimi nga stok i zakonshëm. |
| Lëshim | Një debit për çdo segment të përgatitjes së verifikuar. Sistemi e mbyll rezervimin dhe krijon dorëzimin në të njëjtin transaksion. Pranimi i dorëzimit ruan vetëm evidencë kujdestarie. |
| Kthim | Një kredit në karantinë për rreshtin e identifikuar të lëshimit, brenda sasisë së mbetur dhe me produkt, lot dhe referencë të saktë. Pranohet edhe pas mbylljes së episodit nga aktori i autorizuar i stokut. |
| Asgjësim i raportuar | Debit i autorizuar nga karantina me referencë dëshmie, pa tejkaluar sasinë e lirë. Procedura fizike mbetet jashtë databazës. |
| Rregullim | Rresht kompensues për diferencën e një numërimi të pandryshuar dhe të aprovuar në mënyrë të pavarur. Kur diferenca është zero, ruhet evidenca e konfirmimit dhe nuk krijohet lëvizje. |

Një trigger i shtyrë verifikon formën e çdo lëvizjeje në commit. Pas mbylljes së transaksionit, hyrjet e mëvonshme në të njëjtin dokument stoku refuzohen. Ndryshimet në dëshmi, fshirjet dhe `TRUNCATE` refuzohen në përdorimin e zakonshëm. Referenca jo bosh e lëvizjes është unike për spital dhe lloj. Kthimet, asgjësimet, rezervimet dhe numërimet ruhen edhe kur procesi klinik i lidhur është mbyllur, sipas marrëdhënies përkatëse me lëvizjen.

## Gjendjet dhe kalimet

| Nga | Veprimi me aktor | Gjendja dhe parakushtet |
| --- | --- | --- |
| Kërkesë e re | Mjeku i ekipit ekzekuton `create_request` | Episod aktiv dhe pacient përputhës. Krijohen kërkesa, një ose disa artikuj dhe detyrat e detyrueshme. Duplikati aktiv i të njëjtit produkt refuzohet. |
| Artikull në pritje | Farmacisti i specializuar ekzekuton `review_item` | `APPROVED` mundëson caktim. `CLARIFICATION` pret mjekun. `REJECTED` ruan shkakun dhe mbyll artikullin sipas rregullave të varësive. |
| Në sqarim | Mjeku i autorizuar ekzekuton `correct_item` | Sasia korrigjohet me artikull zëvendësues që ruan lidhjen, produktin dhe versionin. Zëvendësuesi kërkon rishikim të ri. |
| Rishikuar | Menaxhuesi i farmacisë cakton dhe profesionisti i caktuar pranon | `ASSIGNED` → `ACCEPTED`. Refuzimi i caktimit lë detyrën për ricaktim sipas Workflow. |
| Pranuar | Personi i caktuar rezervon ose liron | E pjesshme, e plotë, e liruar ose për vëmendje. Lirimi rutinë lejohet vetëm përpara përgatitjes. |
| Rezervuar plotësisht | Personi i caktuar ekzekuton `prepare_item` | Evidenca lidh sasinë, njësinë dhe listën e saktë të rezervimeve. Kontrollohen loti, skadimi, gjendja dhe varësitë. Workflow kalon në `PENDING_VERIFICATION`. |
| Përgatitur | Verifikues tjetër me specializimin përkatës ekzekuton `verify_preparation` | `VERIFIED` ose refuzim me arsye. Përgatitja pas refuzimit krijon version të ri dhe verifikim të ri mbi rezervime ende të vlefshme. |
| Verifikuar | Personi i caktuar ekzekuton `issue_item` | Rikonfirmohet përzgjedhshmëria e loteve, verifikimi dhe marrësi i ekipit të kujdesit. Debiti, mbyllja e rezervimit dhe dorëzimi me kujdestari në pritje regjistrohen një herë. |
| Kujdestari në pritje | Marrësi i emërtuar ekzekuton `confirm_handover` | Pranimi i sasisë së plotë mbyll detyrën. Mospërputhja regjistrohet dhe mban punën të pazgjidhur. Kthimi para pranimit bllokon pranimin e plotë. |
| Artikull pa përgatitje | Mjeku i autorizuar anulon me arsye | Rezervimet aktive duhet të lirohen. Varësitë aktive kontrollohen dhe anulimi mbetet pjesë e historisë. |
| Kërkesë me artikuj të zgjidhur | Farmacisti i autorizuar ekzekuton `close_request` | `COMPLETED` për kërkesë me lëshim të pranuar dhe anulime të dokumentuara. `CANCELLED` kur të gjithë artikujt janë anuluar shprehimisht. |

Varësitë mund të lidhen vetëm për artikuj të parishikuar brenda së njëjtës kërkesë. Shared Workflow verifikon ciklet dhe parakushtet. Operacionet gjenerike të Workflow mbi kërkesat e farmacisë refuzohen dhe përditësimi i detyrës verifikon lidhjen me dëshminë e farmacisë. Care zbaton rregullin ekzistues për përgjegjësitë me kërkesa aktive. Mbyllja e episodit dhe krijimi i përgjegjësisë konkurrojnë mbi të njëjtin episod. Historiku ruhet nga çelësat me `RESTRICT`, auditimi dhe lejet kontekstuale.

## Kufizime aktive dhe rakordimi

Vendosja ose heqja e një kufizimi avancon `safety_generation`. Pas ndryshimit, një rezervim i vjetër e ruan lidhjen historike, por provat e tij nuk autorizojnë lëshimin e zakonshëm. Kontrolli i përzgjedhshmërisë përsëritet në rezervim, përgatitje, verifikim pozitiv dhe lëshim. Ndryshimi gjatë përgatitjes mban stokun e rezervuar, historikun dhe detyrën të pazgjidhur deri në një procedurë të autorizuar të rikuperimit. Kufizimi mbi lotin mund të dokumentojë karantinë, recall, skadim, identitet ose cilësi. Evidenca e heqjes është e atribuueshme. As heqja e kufizimit dhe as kalimi i kohës nuk e rikthejnë rezervimin e mëparshëm në rrjedhë. Stoku në vendndodhje karantine mbetet i përjashtuar nga rezervimi.

Numërimi evidenton sasinë e regjistruar, sasinë e raportuar, rezervimet dhe versionin e bilancit. Një numërim i hapur bllokon lëvizjet rutinë. Një rregullim kërkon aktor tjetër, të njëjtën sasi fizike të regjistruar si në evidencë dhe numërim që mbulon rezervimet aktuale. Mungesa nën sasinë e rezervuar mbahet si mospërputhje dhe bllokon përgatitjen e lëshimin. Lirimi rutinë para përgatitjes mund të zgjidhë rezervimin e paprekur. Rinumërimi i pavarur mban numërimin e vjetër si `SUPERSEDED`. Rregullimi regjistron kredit ose debit kompensues dhe nuk ndryshon lëvizjet ekzistuese.


## Marrëdhëniet kryesore

Diagrami tregon identitetet autoritative dhe lidhjet e përdorura më shpesh. Entitetet në skemën e farmacisë janë me shkronja të mëdha këtu. Çelësat e saktë janë në fjalorin pas diagramit.

```mermaid
erDiagram
    HOSPITALS ||--o{ PHARMACY_PRODUCTS : "katalog"
    DEPARTMENTS ||--o{ STOCK_LOCATIONS : "përgjegjësi"
    ROOMS o|--o{ STOCK_LOCATIONS : "vendndodhje opsionale"
    INVENTORY_UNITS ||--o{ PHARMACY_PRODUCTS : "njësi bazë"
    PHARMACY_PRODUCTS ||--o{ PRODUCT_REVISIONS : "rishikime"
    PRODUCT_REVISIONS ||--o{ UNIT_CONVERSIONS : "faktorë"
    PRODUCT_REVISIONS ||--o{ BATCHES : "lote"
    BATCHES ||--o{ BATCH_RESTRICTIONS : "historik"
    BATCHES ||--o{ STOCK_BALANCES : "gjendje"
    STOCK_LOCATIONS ||--o{ STOCK_BALANCES : "ku ndodhet"
    STOCK_BALANCES ||--o{ RECONCILIATIONS : "numërime sipas lotit dhe vendit"
    PATIENTS ||--o{ ENCOUNTERS : "episode"
    ENCOUNTERS ||--o{ PHARMACY_REQUESTS : "kërkesa"
    SERVICE_REQUESTS ||--o| PHARMACY_REQUESTS : "zgjerim"
    PHARMACY_REQUESTS ||--|{ REQUEST_ITEMS : "artikuj"
    WORKFLOW_TASKS ||--o| REQUEST_ITEMS : "detyrë"
    PRODUCT_REVISIONS ||--o{ REQUEST_ITEMS : "rishikim i fiksuar"
    REQUEST_ITEMS ||--o| ITEM_REVIEWS : "vendim"
    REQUEST_ITEMS ||--o{ STOCK_RESERVATIONS : "segmente"
    BATCHES ||--o{ STOCK_RESERVATIONS : "lot"
    STOCK_LOCATIONS ||--o{ STOCK_RESERVATIONS : "vend"
    REQUEST_ITEMS ||--o{ PREPARATIONS : "versione pas refuzimit"
    PREPARATIONS ||--|{ PREPARATION_ALLOCATIONS : "listë e saktë"
    STOCK_RESERVATIONS ||--o{ PREPARATION_ALLOCATIONS : "gjurmë"
    PREPARATIONS ||--o| PREPARATION_VERIFICATIONS : "vendim i pavarur"
    WORKFLOW_VERIFICATIONS ||--o| PREPARATION_VERIFICATIONS : "provë workflow"
    PREPARATIONS ||--o| HANDOVERS : "lëshim"
    HANDOVERS ||--o| HANDOVER_RECEIPTS : "dëshmi nga marrësi"
    HANDOVERS ||--|{ HANDOVER_LINES : "debite"
    STOCK_TRANSACTIONS ||--|{ STOCK_ENTRIES : "lëvizje"
    STOCK_ENTRIES ||--o| HANDOVER_LINES : "debit"
    HANDOVER_LINES ||--o{ RETURN_RECEIPTS : "kthime të kufizuara"
    STOCK_ENTRIES ||--o| RETURN_RECEIPTS : "kredit"
```

## Autorizimi dhe mbrojtja

| Veprimi | Konteksti që kontrollohet |
| --- | --- |
| Konfigurim i njësisë dhe produktit | `HOSPITAL_ADMIN` me lejen e katalogut, profil, spital, anëtarësi dhe personel aktivë. |
| Konfigurim i vendndodhjes | `HOSPITAL_ADMIN` ose `DEPARTMENT_ADMIN` i caktuar në departament. Dhoma, kur përdoret, duhet të jetë aktive dhe e caktuar aty. |
| Inventari | `PHARMACIST` me lejen e operacionit, caktim aktiv në departamentin e stokut. Transferimi kontrollon të dy departamentet. Kufizimi dhe pastrimi i tij kontrollojnë departamentin kujdestar të lotit. |
| Porositje, sqarim dhe anulim | `DOCTOR` me leje efektive, caktim në departamentin burimor, ekip aktiv për episodin dhe vërtetim të spitalit e pacientit. |
| Lexim i kërkesës dhe i historisë | Ekipi klinik i autorizuar i episodit ose farmacisti me lejen përkatëse në departamentin pritës. Projeksionet e inventarit kërkojnë kontekst stoku dhe heqin të dhënat e pacientit. |
| Rishikim, rezervim, përgatitje, verifikim dhe lëshim | `PHARMACIST` në departamentin pritës me specializimin aktiv që referon versioni i produktit. Rezervimi, lirimi, përgatitja dhe lëshimi kontrollojnë edhe caktimin e pranuar. Menaxhuesi i caktimit kontrollon specializimin e kandidatit. |
| Pranim i dorëzimit | Vetëm marrësi i emërtuar me `DOCTOR`, `NURSE` ose `HEAD_NURSE`, leje pranimi, anëtarësi aktive në ekipin e episodit dhe departamentin burimor. |
| Ndarje detyrash | Përgatitësi dhe verifikuesi duhet të jenë persona të ndryshëm. Numëruesi dhe aprovuesi i rakordimit duhet të ndryshojnë. Pastrimi i kufizimit dhe rinumërimi përdorin aktor tjetër nga autori i evidencës fillestare. |
| Rezultate klinike | Farmacia nuk jep leje Lab ose Radiology. Draftet dhe rezultatet e lëshuara vazhdojnë të kontrollohen nga kontratat përkatëse. Një integrim i miratuar më vonë do të kërkonte qëllim, leje dhe versionin e saktë të lëshuar. |

Tekniku, pastruesi, personeli i transportit dhe mirëmbajtësi nuk marrin leje mbi kërkesat e farmacisë. Rolet administrative të katalogut dhe vendndodhjes nuk vendosin autoritet klinik. Specializimi në Care është kusht i aplikacionit. Verifikimi i licencave profesionale mbetet funksionalitet i veçantë.

### Matrica e lejeve

Çdo kod më poshtë ka parashtesën `pharmacy.`. Katalogu shton 27 leje dhe 41 lidhje në gjashtë role të IAM. Roli `PHARMACIST` është ekzistues.

| Roli | Lejet e shtuara |
| --- | --- |
| `HOSPITAL_ADMIN` | `catalog.read`, `catalog.manage`, `stock.location.manage` |
| `DEPARTMENT_ADMIN` | `catalog.read`, `stock.location.manage` |
| `DOCTOR` | `catalog.read`, `request.read`, `handover.receive`, `history.read`, `request.create`, `request.cancel` |
| `NURSE` | `catalog.read`, `request.read`, `handover.receive`, `history.read` |
| `HEAD_NURSE` | `catalog.read`, `request.read`, `handover.receive`, `history.read` |
| `PHARMACIST` | `catalog.read`, `batch.register`, `inventory.read`, `inventory.receive`, `inventory.transfer`, `inventory.dispose`, `inventory.reconcile`, `inventory.adjust`, `batch.restrict`, `batch.restriction.clear`, `request.read`, `request.review`, `request.assign`, `request.accept`, `request.complete`, `stock.reserve`, `stock.release`, `preparation.record`, `preparation.verify`, `handover.issue`, `return.record`, `history.read` |

### RLS dhe privilegjet në PostgreSQL

| Subjekti | Skema dhe tabela | Funksionet |
| --- | --- | --- |
| Pronari i migrimeve | Zotëron skemën. Administrimi i besuar i DDL. Trigger-at zbatojnë integritetin edhe kur roli administrativ ka qasje në tabelë. | Hyrje administrative dhe funksione të brendshme. |
| `hospitalflow_runtime` | `USAGE` te skema dhe te tipat enum të hyrjeve. Të 22 tabelat kanë RLS me `pharmacy_runtime_deny` dhe `USING (false) WITH CHECK (false)`. Asnjë privilegj tabele në skemë. | `EXECUTE` vetëm mbi listën e lejuar. Hyrjet me `SECURITY DEFINER` përdorin `search_path = pg_catalog, pg_temp`, referenca të kualifikuara dhe kontrollojnë identitetin e transaksionit. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` dhe rolet pa grant | Pa qasje në skemë ose tabela. | Pa ekzekutim në skemë. |

Hyrjet, rolet dhe nënshkrimet e autorizuara përcaktohen në seksionin `GRANT EXECUTE` të migrimit. Ky konfigurim ka 41 funksione të thirrshme nga runtime. Tabelat ruajnë çelësa të përbërë me `hospital_id` për lidhjet me Care, Workflow, Org dhe Pharmacy. Ku lidhja kërkon identitet shtesë, FK përfshin episodin, departamentin, versionin e produktit, njësinë, detyrën, përgatitjen ose dokumentin e stokut. Pacienti dhe kujdestaria mbahen nga ana e kërkesës. Ngjarjet dhe outbox-i përdorin tabelat qendrore ekzistuese dhe ACL-të e tyre.

## Transaksionet, bllokimi dhe idempotenca

- Hyrjet nga aplikacioni përdorin `DatabaseService.transactionAs`. Identiteti i verifikuar vendoset vetëm gjatë transaksionit. Autorizimi rishikohet para rikthimit të një rezultati të ruajtur.
- Rrjedhat që krijojnë ose ndryshojnë përgjegjësinë klinike bllokojnë episodin, mbrojnë identitetin e pacientit me bllokim të përbashkët dhe bllokojnë kërkesën Workflow dhe kërkesën Pharmacy. Artikujt dhe nënentitetet e kërkesës serializohen nga prindi. Stoku bllokohet më pas. Kthimi përdor pjesën e rendit që nis te kërkesa Workflow dhe kërkesa Pharmacy, që të lejohet edhe pas mbylljes së episodit. Të dyja rrjedhat e kujdestarisë përdorin bllokimin e kërkesës përpara regjistrit dhe dorëzimit.
- Stoku bllokon vendndodhjet në rend UUID, pastaj lotet në rend UUID, bilancet dhe rezervimet sipas operacionit. Përzgjedhja bëhet sipas FEFO pasi lotet janë bllokuar. Versioni i vendndodhjes avancohet edhe për mutacione stoku, që snapshot-et e vjetra të rishikohen. Kufizimet që prekin vetëm një lot bllokojnë lotin. Rrjedhat e kujdestarisë bllokojnë dorëzimin përpara konfirmimit ose kthimit. [Dokumentacioni PostgreSQL 18 për bllokimet](https://www.postgresql.org/docs/18/explicit-locking.html).
- Krahasimi me versionin e pritshëm përdoret për kërkesa, konfigurim, kufizime dhe numërim, sipas kontratës. Thirrjet e dështimit me `40001` kërkojnë rilexim dhe rivlerësim. Pas një konflikti të përkohshëm, aplikacioni mund të riprovojë një transaksion të tërë me kufi dhe me të njëjtin çelës vetëm kur ruan të njëjtat argumente. `23514` sinjalizon konflikt me invariantin ose gjendjen. `42501` sinjalizon refuzim autorizimi. `23505` mbulon referencat dyfishe ose ripërdorim çelësi me argumente të ndryshme.
- `hospitalflow_workflow.idempotency` lidh spitalin, aktorin, operacionin, UUID-në e përsëritjes, hash-in e argumenteve dhe ID-në e rezultatit. Çelësi mund të riprovojë kërkesën e njëjtë pa debit ose kredit shtesë. Dështimi i transaksionit heq edhe pretendimin mbi çelësin.

## Auditimi dhe outbox-i

`workflow_events` mban aktorin e verifikuar, spitalin, burimin, kërkesën kur ekziston, llojin nga `pharmacy.*`, kohën dhe korrelacionin me transaksionin. Llojet mbulojnë katalogun, lotin, pranimin dhe transferimin e stokut, kufizimet dhe pastrimin, rakordimin, porosinë, vendimin, caktimin, rezervimin, lirimin, përgatitjen, verifikimin, lëshimin, pranimin, mospërputhjen, kthimin, anulimin dhe mbylljen. Evidenca ruhet bashkë me ndryshimet e domenit dhe regjistrit.

Outbox-i përdor `schema_version=1` dhe vetëm `resourceId` me `requestId` kur është i zbatueshëm. Dërgimi, renditja, riprovimi dhe deduplikimi i jashtëm presin publikuesin e autorizuar. Marrësi i ardhshëm mund të përdorë `event_id` për deduplikim dhe të rilexojë një burim vetëm me autorizim efektiv. Mesazhi i përkohshëm i outbox-it nuk mbart dozë, udhëzim, lot, identitet të pacientit ose të dhëna të tjera klinike.


## Fjalori i të dhënave

Të gjitha tabelat e mëposhtme janë në skemën `hospitalflow_pharmacy`. Tipat enum janë në të njëjtën skemë. Sintaksa `PRIMARY KEY`, `NOT NULL`, `DEFAULT` dhe kufizimet jepen si në SQL. Çelësat kryesorë dhe unikë krijojnë indekse të nënkuptuara në PostgreSQL. Përkufizimet autoritative, trigger-at dhe trupat e funksioneve janë në migrimin e versionuar. [Migrimi SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql) · [Modelet Prisma](../../backend/prisma/schema.prisma).

| Tipi | Vlerat |
| --- | --- |
| `conversion_kind` | `PACKAGE`, `DISPENSING` |
| `location_kind` | `ORDINARY`, `QUARANTINE` |
| `restriction_reason` | `QUARANTINE`, `RECALL`, `EXPIRATION`, `IDENTITY`, `QUALITY` |
| `review_decision` | `APPROVED`, `CLARIFICATION`, `REJECTED` |
| `item_reason` | `ORDERING_REVIEW`, `CONTEXT_UNRESOLVED`, `PRODUCT_UNAVAILABLE`, `DUPLICATE_REQUEST`, `QUANTITY_CORRECTION` |
| `reservation_end` | `RELEASED`, `ISSUED` |
| `verification_reason` | `IDENTITY_REVIEW`, `ALLOCATION_REVIEW`, `DOCUMENTATION_REVIEW` |
| `movement_kind` | `RECEIPT`, `TRANSFER`, `ISSUE`, `RETURN`, `ADJUSTMENT`, `DISPOSAL` |
| `custody_discrepancy` | `QUANTITY`, `IDENTITY`, `CONDITION`, `DOCUMENTATION` |
| `return_condition` | `SEALED_REPORTED`, `DAMAGED_REPORTED`, `UNRESOLVED` |
| `count_reason` | `COUNT_VARIANCE`, `DOCUMENTED_CORRECTION` |
| `count_disposition` | `CONFIRMED`, `ADJUSTED`, `SUPERSEDED` |

### `inventory_units`

Njësia inventariale e autorizuar me kod, etiketë dhe saktësi.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `label` | `varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `decimal_places` | `smallint NOT NULL CHECK (decimal_places BETWEEN 0 AND 6)` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `products`

Identiteti i qëndrueshëm, qasja për porosi të re dhe versioni administrativ.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `code` | `varchar(20) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,19}$')` |
| `active` | `boolean NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `created_by_staff_id` | `uuid NOT NULL` |
| `created_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`
- `UNIQUE (hospital_id,id,base_unit_id)`
- `FOREIGN KEY (hospital_id,base_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `product_revisions`

Publikimi i katalogut, fuqia dhe forma, provenienca dhe specializimi.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `product_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `display_name` | `varchar(120) NOT NULL CHECK (btrim(display_name)=display_name AND display_name<>'' AND display_name !~ '[[:cntrl:]]')` |
| `form_code` | `varchar(32) NOT NULL CHECK (form_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$')` |
| `strength_label` | `varchar(80) NOT NULL CHECK (btrim(strength_label)=strength_label AND strength_label<>'' AND strength_label !~ '[[:cntrl:]]')` |
| `ingredient_reference` | `varchar(80) CHECK (ingredient_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `source_code` | `varchar(32) NOT NULL CHECK (source_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$')` |
| `source_reference` | `varchar(80) CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `specialization_id` | `uuid NOT NULL` |
| `published_by_staff_id` | `uuid NOT NULL` |
| `published_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,product_id,revision)`
- `UNIQUE (hospital_id,product_id,id,base_unit_id)`
- `UNIQUE (hospital_id,id,base_unit_id)`
- `FOREIGN KEY (hospital_id,product_id,base_unit_id) REFERENCES hospitalflow_pharmacy.products(hospital_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `unit_conversions`

Faktori i saktë nga njësi paketimi ose shpërndarjeje drejt bazës së rishikimit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `product_revision_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `input_unit_id` | `uuid NOT NULL` |
| `kind` | `hospitalflow_pharmacy.conversion_kind NOT NULL` |
| `factor` | `decimal(24,6) NOT NULL CHECK (factor>0 AND factor<'Infinity')` |

- `CONSTRAINT pharmacy_conversion_once_per_unit UNIQUE (hospital_id,product_revision_id,input_unit_id)`
- `CONSTRAINT pharmacy_conversion_context UNIQUE (hospital_id,product_revision_id,input_unit_id,id)`
- `FOREIGN KEY (hospital_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,input_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (input_unit_id<>base_unit_id)`

### `stock_locations`

Vendndodhja e kontrolluar organizative, me lloj të fiksuar dhe aktivizim të versionuar.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `room_id` | `uuid` |
| `code` | `varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `label` | `varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `kind` | `hospitalflow_pharmacy.location_kind NOT NULL` |
| `active` | `boolean NOT NULL` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `configured_by_staff_id` | `uuid NOT NULL` |
| `configured_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,department_id,code)`
- `UNIQUE (hospital_id,department_id,id)`
- `FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `batches`

Loti i fiksuar i produktit dhe rishikimit, me datë të njohur ose të panjohur.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `product_id` | `uuid NOT NULL` |
| `product_revision_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `steward_department_id` | `uuid NOT NULL` |
| `lot_code` | `varchar(48) NOT NULL CHECK (lot_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_.-]{0,47}$')` |
| `provenance_reference` | `varchar(80) CHECK (provenance_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `expires_on` | `date CHECK (isfinite(expires_on))` |
| `safety_generation` | `integer NOT NULL DEFAULT 0 CHECK (safety_generation>=0)` |
| `registered_by_staff_id` | `uuid NOT NULL` |
| `registered_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,product_id,lot_code)`
- `UNIQUE (hospital_id,id,product_id,product_revision_id,base_unit_id)`
- `FOREIGN KEY (hospital_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,product_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,steward_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,registered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

- `CREATE INDEX pharmacy_batches_product_expiry_idx ON hospitalflow_pharmacy.batches(hospital_id,product_id,expires_on);`

### `batch_restrictions`

Historiku i kufizimit, arsyes dhe heqjes së atribuuar.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `batch_id` | `uuid NOT NULL` |
| `reason` | `hospitalflow_pharmacy.restriction_reason NOT NULL` |
| `evidence_reference` | `varchar(80) NOT NULL CHECK (evidence_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `recorded_by_staff_id` | `uuid NOT NULL` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `cleared_by_staff_id` | `uuid` |
| `cleared_at` | `timestamptz(3)` |
| `clearance_reference` | `varchar(80) CHECK (clearance_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |

- `UNIQUE (hospital_id,id)`
- `FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,cleared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (num_nonnulls(cleared_by_staff_id,cleared_at,clearance_reference) IN (0,3))`
- `CHECK (cleared_at IS NULL OR (cleared_at>=recorded_at AND cleared_by_staff_id<>recorded_by_staff_id))`

- `CREATE UNIQUE INDEX pharmacy_active_batch_restriction ON hospitalflow_pharmacy.batch_restrictions(hospital_id,batch_id,reason) WHERE cleared_at IS NULL;`

### `stock_balances`

Gjendja e projektuar për lot dhe vendndodhje.

| Fusha | Përkufizimi |
| --- | --- |
| `hospital_id` | `uuid NOT NULL` |
| `batch_id` | `uuid NOT NULL` |
| `location_id` | `uuid NOT NULL` |
| `on_hand` | `decimal(24,6) NOT NULL DEFAULT 0 CHECK (on_hand>=0 AND on_hand<'Infinity')` |
| `reserved` | `decimal(24,6) NOT NULL DEFAULT 0 CHECK (reserved>=0 AND reserved<=on_hand)` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |

- `PRIMARY KEY (hospital_id,batch_id,location_id)`
- `FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

- `CREATE INDEX pharmacy_balances_location_idx ON hospitalflow_pharmacy.stock_balances(hospital_id,location_id,batch_id);`

### `requests`

Zgjerimi i kërkesës Workflow me personelin porositës dhe kontekstin Care.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `patient_id` | `uuid NOT NULL` |
| `encounter_id` | `uuid NOT NULL` |
| `source_department_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `ordered_by_staff_id` | `uuid NOT NULL` |
| `ordered_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `version` | `integer NOT NULL DEFAULT 0 CHECK (version>=0)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,id,department_id)`
- `FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,ordered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

- `CREATE INDEX pharmacy_requests_encounter_idx ON hospitalflow_pharmacy.requests(hospital_id,encounter_id);`

### `request_items`

Sasia e kërkuar në njësinë hyrëse dhe njësinë bazë për produktin e zgjedhur. Lidh edhe korrigjimin dhe detyrën.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `product_id` | `uuid NOT NULL` |
| `product_revision_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `ordered_unit_id` | `uuid NOT NULL` |
| `ordered_quantity` | `decimal(24,6) NOT NULL CHECK (ordered_quantity>0 AND ordered_quantity<'Infinity')` |
| `base_quantity` | `decimal(24,6) NOT NULL CHECK (base_quantity>0 AND base_quantity<'Infinity')` |
| `conversion_id` | `uuid` |
| `position` | `integer NOT NULL CHECK (position BETWEEN 1 AND 99)` |
| `replaces_id` | `uuid UNIQUE` |
| `task_id` | `uuid NOT NULL UNIQUE` |
| `created_by_staff_id` | `uuid NOT NULL` |
| `created_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `disposed_by_staff_id` | `uuid` |
| `disposed_at` | `timestamptz(3)` |
| `disposition_reason` | `hospitalflow_pharmacy.item_reason` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,request_id,position)`
- `UNIQUE (hospital_id,request_id,id,product_id)`
- `UNIQUE (hospital_id,request_id,id,product_id,product_revision_id,base_unit_id,department_id)`
- `FOREIGN KEY (hospital_id,request_id,department_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,product_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,ordered_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,product_revision_id,ordered_unit_id,conversion_id) REFERENCES hospitalflow_pharmacy.unit_conversions(hospital_id,product_revision_id,input_unit_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,replaces_id,product_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,request_id,id,product_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,disposed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((conversion_id IS NULL)=(ordered_unit_id=base_unit_id))`
- `CHECK (conversion_id IS NOT NULL OR ordered_quantity=base_quantity)`
- `CHECK (num_nonnulls(disposed_by_staff_id,disposed_at,disposition_reason) IN (0,3))`
- `CHECK (replaces_id IS NULL OR replaces_id<>id)`

- `CREATE UNIQUE INDEX pharmacy_current_request_product ON hospitalflow_pharmacy.request_items(hospital_id,request_id,product_id) WHERE disposed_at IS NULL;`

### `item_reviews`

Vendimi një herë për artikull me autor, kohë dhe arsyen kur kërkohet.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `decision` | `hospitalflow_pharmacy.review_decision NOT NULL` |
| `reason` | `hospitalflow_pharmacy.item_reason` |
| `reviewed_by_staff_id` | `uuid NOT NULL` |
| `reviewed_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,item_id)`
- `FOREIGN KEY (hospital_id,item_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((decision='APPROVED')=(reason IS NULL))`

### `stock_reservations`

Segment i ndarë i stokut të mbajtur me gjeneratën e lotit dhe historikun e zgjidhjes.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `department_id` | `uuid NOT NULL` |
| `product_id` | `uuid NOT NULL` |
| `product_revision_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `batch_id` | `uuid NOT NULL` |
| `location_id` | `uuid NOT NULL` |
| `quantity` | `decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity')` |
| `request_version` | `integer NOT NULL CHECK (request_version>=0)` |
| `safety_generation` | `integer NOT NULL CHECK (safety_generation>=0)` |
| `reserved_by_staff_id` | `uuid NOT NULL` |
| `reserved_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `ended_by_staff_id` | `uuid` |
| `ended_at` | `timestamptz(3)` |
| `end_reason` | `hospitalflow_pharmacy.reservation_end` |

- `UNIQUE (hospital_id,item_id,id)`
- `UNIQUE (hospital_id,item_id,batch_id,location_id,request_version)`
- `FOREIGN KEY (hospital_id,request_id,item_id,product_id,product_revision_id,base_unit_id,department_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,request_id,id,product_id,product_revision_id,base_unit_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,batch_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id,product_id,product_revision_id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,department_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,batch_id,location_id) REFERENCES hospitalflow_pharmacy.stock_balances(hospital_id,batch_id,location_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,ended_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (num_nonnulls(ended_at,ended_by_staff_id,end_reason) IN (0,3))`
- `CHECK (ended_at IS NULL OR ended_at>=reserved_at)`

- `CREATE INDEX pharmacy_reservations_active_idx ON hospitalflow_pharmacy.stock_reservations(hospital_id,batch_id,location_id) WHERE ended_at IS NULL;`

### `preparations`

Evidenca e përgatitjes së versionuar për artikull, me verifikimin e Workflow.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `task_id` | `uuid NOT NULL` |
| `workflow_verification_id` | `uuid NOT NULL UNIQUE` |
| `revision` | `integer NOT NULL CHECK (revision>0)` |
| `quantity` | `decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity')` |
| `prepared_by_staff_id` | `uuid NOT NULL` |
| `prepared_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,item_id,id)`
- `UNIQUE (hospital_id,item_id,revision)`
- `UNIQUE (hospital_id,item_id,id,workflow_verification_id)`
- `FOREIGN KEY (hospital_id,item_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,prepared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `preparation_allocations`

Lista lidhëse që identifikon segmentet e sakta për një version përgatitjeje.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `preparation_id` | `uuid NOT NULL` |
| `reservation_id` | `uuid NOT NULL` |

- `UNIQUE (hospital_id,item_id,preparation_id,reservation_id)`
- `FOREIGN KEY (hospital_id,item_id,preparation_id) REFERENCES hospitalflow_pharmacy.preparations(hospital_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,item_id,reservation_id) REFERENCES hospitalflow_pharmacy.stock_reservations(hospital_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `preparation_verifications`

Vendimi i atribuueshëm, i lidhur me versionin e përgatitjes dhe Workflow.

| Fusha | Përkufizimi |
| --- | --- |
| `preparation_id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `workflow_verification_id` | `uuid NOT NULL UNIQUE` |
| `approved` | `boolean NOT NULL` |
| `rejection_reason` | `hospitalflow_pharmacy.verification_reason` |
| `verified_by_staff_id` | `uuid NOT NULL` |
| `verified_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,item_id,preparation_id,approved)`
- `FOREIGN KEY (hospital_id,item_id,preparation_id,workflow_verification_id) REFERENCES hospitalflow_pharmacy.preparations(hospital_id,item_id,id,workflow_verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (approved=(rejection_reason IS NULL))`

### `stock_transactions`

Dokumenti i pandryshueshëm i lëvizjes me kontekst, aktor dhe referencë.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT` |
| `request_id` | `uuid` |
| `kind` | `hospitalflow_pharmacy.movement_kind NOT NULL` |
| `business_reference` | `varchar(80) CHECK (business_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$')` |
| `operated_by_staff_id` | `uuid NOT NULL` |
| `recorded_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `recorded_xid` | `varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,kind,business_reference)`
- `FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,operated_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((kind IN ('ISSUE','RETURN'))=(request_id IS NOT NULL))`
- `CHECK (kind NOT IN ('RETURN','DISPOSAL') OR business_reference IS NOT NULL)`

### `stock_entries`

Rreshti i saktë i debitit ose kreditit me lot, vendndodhje, produkt dhe konvertim.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `transaction_id` | `uuid NOT NULL` |
| `line_number` | `integer NOT NULL CHECK (line_number>0)` |
| `batch_id` | `uuid NOT NULL` |
| `location_id` | `uuid NOT NULL` |
| `product_id` | `uuid NOT NULL` |
| `product_revision_id` | `uuid NOT NULL` |
| `base_unit_id` | `uuid NOT NULL` |
| `input_unit_id` | `uuid NOT NULL` |
| `conversion_id` | `uuid` |
| `input_quantity` | `decimal(24,6) NOT NULL CHECK (input_quantity>0 AND input_quantity<'Infinity')` |
| `signed_quantity` | `decimal(24,6) NOT NULL CHECK (signed_quantity<>0 AND abs(signed_quantity)<'Infinity')` |

- `UNIQUE (hospital_id,transaction_id,id)`
- `UNIQUE (hospital_id,transaction_id,line_number)`
- `FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,batch_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id,product_id,product_revision_id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,input_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,product_revision_id,input_unit_id,conversion_id) REFERENCES hospitalflow_pharmacy.unit_conversions(hospital_id,product_revision_id,input_unit_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK ((conversion_id IS NULL)=(input_unit_id=base_unit_id))`
- `CHECK (conversion_id IS NOT NULL OR input_quantity=abs(signed_quantity))`

- `CREATE INDEX pharmacy_stock_entries_context_idx ON hospitalflow_pharmacy.stock_entries(hospital_id,batch_id,location_id);`

### `handovers`

Pika e lëshimit dhe marrësi i emërtuar, një herë për artikull të verifikuar.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `request_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL UNIQUE` |
| `preparation_id` | `uuid NOT NULL UNIQUE` |
| `approved` | `boolean NOT NULL DEFAULT true CHECK (approved)` |
| `transaction_id` | `uuid NOT NULL UNIQUE` |
| `quantity` | `decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity')` |
| `issued_by_staff_id` | `uuid NOT NULL` |
| `receiver_staff_id` | `uuid NOT NULL` |
| `issued_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `custody_version` | `integer NOT NULL DEFAULT 0 CHECK (custody_version>=0)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,item_id,id,preparation_id,transaction_id)`
- `FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,item_id,preparation_id,approved) REFERENCES hospitalflow_pharmacy.preparation_verifications(hospital_id,item_id,preparation_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,issued_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,receiver_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (issued_by_staff_id<>receiver_staff_id)`

### `handover_lines`

Identifikon rreshtin e debitit dhe segmentin e lëshuar të përgatitjes.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `handover_id` | `uuid NOT NULL` |
| `item_id` | `uuid NOT NULL` |
| `preparation_id` | `uuid NOT NULL` |
| `reservation_id` | `uuid NOT NULL UNIQUE` |
| `transaction_id` | `uuid NOT NULL` |
| `stock_entry_id` | `uuid NOT NULL UNIQUE` |

- `UNIQUE (hospital_id,id)`
- `FOREIGN KEY (hospital_id,item_id,handover_id,preparation_id,transaction_id) REFERENCES hospitalflow_pharmacy.handovers(hospital_id,item_id,id,preparation_id,transaction_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,item_id,preparation_id,reservation_id) REFERENCES hospitalflow_pharmacy.preparation_allocations(hospital_id,item_id,preparation_id,reservation_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,transaction_id,stock_entry_id) REFERENCES hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

### `handover_receipts`

Evidenca e pranimit ose mospërputhjes nga marrësi i emërtuar.

| Fusha | Përkufizimi |
| --- | --- |
| `handover_id` | `uuid PRIMARY KEY` |
| `hospital_id` | `uuid NOT NULL` |
| `accepted` | `boolean NOT NULL` |
| `discrepancy` | `hospitalflow_pharmacy.custody_discrepancy` |
| `received_quantity` | `decimal(24,6) NOT NULL CHECK (received_quantity>=0 AND received_quantity<'Infinity')` |
| `received_by_staff_id` | `uuid NOT NULL` |
| `received_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `FOREIGN KEY (hospital_id,handover_id) REFERENCES hospitalflow_pharmacy.handovers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (accepted=(discrepancy IS NULL))`

### `return_receipts`

Kredit i kufizuar në karantinë me identifikim të rreshtit fillestar të lëshimit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `handover_line_id` | `uuid NOT NULL` |
| `transaction_id` | `uuid NOT NULL UNIQUE` |
| `stock_entry_id` | `uuid NOT NULL UNIQUE` |
| `quantity` | `decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity')` |
| `condition` | `hospitalflow_pharmacy.return_condition NOT NULL` |
| `received_by_staff_id` | `uuid NOT NULL` |
| `received_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `FOREIGN KEY (hospital_id,handover_line_id) REFERENCES hospitalflow_pharmacy.handover_lines(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,transaction_id,stock_entry_id) REFERENCES hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`

- `CREATE INDEX pharmacy_return_issue_line_idx ON hospitalflow_pharmacy.return_receipts(hospital_id,handover_line_id);`

### `reconciliations`

Numërimi dhe vendimi i pavarur, historiku i rinumërimit dhe rregullimit.

| Fusha | Përkufizimi |
| --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid NOT NULL` |
| `batch_id` | `uuid NOT NULL` |
| `location_id` | `uuid NOT NULL` |
| `recorded_quantity` | `decimal(24,6) NOT NULL CHECK (recorded_quantity>=0 AND recorded_quantity<'Infinity')` |
| `counted_quantity` | `decimal(24,6) NOT NULL CHECK (counted_quantity>=0 AND counted_quantity<'Infinity')` |
| `reserved_at_count` | `decimal(24,6) NOT NULL CHECK (reserved_at_count BETWEEN 0 AND recorded_quantity)` |
| `balance_version` | `integer NOT NULL CHECK (balance_version>=0)` |
| `reason` | `hospitalflow_pharmacy.count_reason NOT NULL` |
| `replaces_id` | `uuid UNIQUE` |
| `counted_by_staff_id` | `uuid NOT NULL` |
| `counted_at` | `timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `disposition` | `hospitalflow_pharmacy.count_disposition` |
| `resolved_by_staff_id` | `uuid` |
| `resolved_at` | `timestamptz(3)` |
| `transaction_id` | `uuid UNIQUE` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,batch_id,location_id,id)`
- `FOREIGN KEY (hospital_id,batch_id,location_id) REFERENCES hospitalflow_pharmacy.stock_balances(hospital_id,batch_id,location_id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,batch_id,location_id,replaces_id) REFERENCES hospitalflow_pharmacy.reconciliations(hospital_id,batch_id,location_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,counted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,resolved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT`
- `CHECK (num_nonnulls(disposition,resolved_by_staff_id,resolved_at) IN (0,3))`
- `CHECK ((transaction_id IS NOT NULL)=(disposition IS NOT DISTINCT FROM 'ADJUSTED'))`
- `CHECK (resolved_at IS NULL OR (resolved_at>=counted_at AND resolved_by_staff_id<>counted_by_staff_id))`
- `CHECK (replaces_id IS NULL OR replaces_id<>id)`

- `CREATE UNIQUE INDEX pharmacy_open_reconciliation ON hospitalflow_pharmacy.reconciliations(hospital_id,batch_id,location_id) WHERE resolved_at IS NULL;`


## Kontratat ndërmjet domeneve

Kufiri i përbashkët për kontratat e implementuara është spitali dhe lidhja me Care. Tabela përshkruan lidhjet e zbatuara dhe kontratat e planifikuara. Për një lidhje të planifikuar, identifikuesi burimor mund të pranohet vetëm pas verifikimit të spitalit, pacientit dhe episodit të përbashkët, me leje të shprehur dhe audit. Një integrim vetëm-lexim nuk merr bllokime mbi stokun. Integrimet e ardhshme duhet të deduplifikojnë ID-në e jashtme të mesazhit dhe të ruajnë arsyen kur referenca nuk mund të verifikohet.

| Domeni | Burimi dhe destinacioni | Autorizimi, të dhënat dhe dështimi | Transaksioni, sinjali dhe puna e shtyrë |
| --- | --- | --- | --- |
| Patient and Staff Management | `care.patients`, `care.encounters`, `care.staff`, ekipet dhe specializimet → FK në kërkesë, produkt dhe personel farmacie | Kontekst i verifikuar i pacientit dhe episodit aktiv për veprimet klinike. Identifikuesit e vetëm të gjendjes. Mospërputhja ose episode të mbyllura refuzohen. Kthimi fizik shikon vetëm lëshimin ekzistues. | Episodi bllokohet përpara kërkesës. Krijimi dhe mbyllja konkurrojnë mbi të. Kërkesat e pazgjidhura bllokojnë mbylljen sipas Care. Dëshmia në `pharmacy.request.created` dhe `pharmacy.return.quarantined`. |
| Doctor and Nurse Coordination | Ekipi Care dhe personeli i spitalit → porositës, marrës i emërtuar dhe konfirmues | Mjeku i ekipit autorizon porosinë. Mjeku ose infermieri i kontekstit pranon dorëzimin e emërtuar. Kontrollohet sasia e lëshuar. Identitet tjetër ose sasi e papërputhshme kërkon rrugë të qartë konflikti. | Care → Workflow → Pharmacy → dorëzimi. `pharmacy.handover.issued`, `received` ose `discrepancy`. Administrimi dhe ndjekja klinike mbeten kontrata të veçanta. |
| Appointment Management | Takimi/episodi ekzistues → referencë e planifikuar e episodit | Krijimi përdor episod aktiv dhe ekipin. ID-ja e takimit nuk krijon autorizim ose sasi. Referenca e paverifikuar refuzohet. | Asnjë shkrim te takimi, asnjë rezervim stoku ose sinjal ndër-domenesh nga takimi. Integrimi kërkon miratim. |
| Laboratory Coordination | `hospitalflow_laboratory.read_released` → referencë e planifikuar ndaj një rezultati të lëshuar e të versionuar | Nuk është dhënë leje farmacie mbi leximin e rezultateve. Kontrata e ardhshme duhet të kufizohet në qëllim, episod dhe version me leje klinike efektive. Draftet vazhdojnë të mbrohen. | Lexim sipas kontratës Lab, pa ndryshim stoku ose detyrë të re. Asnjë abonim ose porosi e gjeneruar. |
| Radiology Coordination | `hospitalflow_radiology.read_released` → referencë e planifikuar ndaj një raporti të lëshuar e të versionuar | Rregullat e leximit dhe të drafteve mbeten në Radiology. Farmacia pa autorizim nuk lexon rezultatet. Nevojitet vetëm referencë e aprovuar, pa imazhe ose përmbajtje të tepërt. | Lexim sipas kontratës Radiology. Pa shkrim, rezervim pajisjeje apo krijim automatik porosie. |
| Ambulance Management | Misioni dhe dorëzimi i ambulancës → referencë e planifikuar pas lidhjes me episodin spitalor | Autoriteti i ekuipazhit nuk përkthehet në leje të farmacisë. Emri dhe sasia e raportuar jashtë spitalit kërkojnë zgjidhje të identitetit dhe burimit para shkrimit. | Asnjë hyrje stoku në paketën aktuale. Kontrata e ardhshme duhet të përdorë autoritetin e episodit dhe çelës mesazhi të deduplifikuar, me dështim të verifikueshëm. |
| Emergency Coordination | Rasti, shkëmbimi mes palëve dhe transferimi i përgjegjësisë → referencë e planifikuar pas dorëzimit të verifikuar | Lejet e dispeçerisë nuk japin qasje te Pharmacy. Porosia, kujdestaria dhe stoku mbeten të kufizuar në spital dhe në episod. | Asnjë transferim ndërspitalor. Rrjedha e ardhshme kërkon kontratë për autoritetin e spitalit pritës, auditorin dhe identifikues unik. |
| Shared Workflow Engine | `service_requests`, `tasks`, caktimet, varësitë, eskalimet dhe verifikimet → zgjerimi Pharmacy | Hyrjet gjenerike nuk përdoren për të lexuar ose avancuar punën e farmacisë. Trigger-i kontrollon se kalimet kanë evidencën përkatëse. Konteksti i pacientit ruhet te kërkesa. | Të gjitha ndryshimet dhe auditimi në një transaksion sipas rendit Care → Workflow → Pharmacy. Dështimi zhbën caktimin, fazën dhe çelësin e përsëritjes. Eskalimet e zakonshme klinike kërkojnë kontratë të veçantë për farmacinë. |
| Equipment and Maintenance | Regjistri qendror dhe rezervimet e menjëhershme/kohore → kontratë e planifikuar për ndonjë pajisje të dedikuar | Sasia e stokut dhe koha e zënies së pajisjes janë dy autoritete të dallueshme. Asnjë përgatitje nuk rezervon pajisje si efekt anësor. | Nuk merren bllokime te rezervimi i pajisjeve nga Pharmacy. Referencat e ardhshme duhet të përdorin portën kanonike dhe rend të koordinuar. |
| Notifications and Audit | Ngjarjet `workflow_events` dhe `outbox` → publikues i planifikuar vetëm për mesazhe të autorizuara | Auditi ruan aktorin dhe burimin. Payload-i i outbox-it mban vetëm identifikues, pa të dhëna klinike. Marrësi i ardhshëm kontrollon anëtarësinë, qëllimin dhe kontekstin. | I njëjti transaksion me veprimin. `event_id` si çelës deduplikimi. Dështimi ruan statusin në pritje dhe nuk përsërit veprimin fizik. Publikimi dhe shpërndarja mbeten të shtyra. |

## Interoperabiliteti i planifikuar

Për një integrim të autorizuar, një hartë e versionuar duhet të lidhë `(hospital, source_system, external_product_id, terminology_version)` me produktin dhe rishikimin lokal. ID-ja e recetës së jashtme, ID-ja e kërkesës lokale, ID-ja e dorëzimit dhe loti mbeten identifikues të dallueshëm. Marrja e mesazhit duhet të verifikojë spitalin dhe identitetin pacient–episod, të deduplifikojë `(hospital, source_system, message_id)`, të refuzojë një ridërgim me përmbajtje të ndryshme dhe të mbajë një proces të autorizuar rakordimi për identifikuesit e pakonfirmuar. Çdo hartë terminologjie dhe revizion ruhet bashkë me Provenance të miratuar. Përshkrimi është kontratë planifikimi.

FHIR R4 dokumenton ndarjen konceptuale midis identitetit të barit, kërkesës, shpërndarjes dhe administrimit. Lidhjet e mëposhtme janë referenca për projektim. Një integrim kërkon zgjedhjen e versionit dhe profilit, kontratën e autorizimit, validimin e mesazheve dhe verifikimin e terminologjisë. [Medication](https://hl7.org/fhir/R4/medication.html) · [MedicationRequest](https://hl7.org/fhir/R4/medicationrequest.html) · [MedicationDispense](https://hl7.org/fhir/R4/medicationdispense.html) · [MedicationAdministration](https://hl7.org/fhir/R4/medicationadministration.html).


## Gjurmueshmëria PH-01 deri PH-13

Statusi i kolonës së dytë i referohet vetëm kontratës PostgreSQL. Për hyrjet e aplikacionit, backend-i i ardhshëm duhet të mbajë `transactionAs`, llojet e sakta dhe përgjigjet e autorizimit. Mobile kërkon ndërfaqet përkatëse dhe nuk thërret SQL-në drejtpërdrejt. Testet bëjnë verifikimin me role të kufizuara mbi PostgreSQL 18 dhe të dhëna sintetike.

| Kërkesa | Entitetet dhe pranimi i verifikueshëm | Leja dhe veprimi | Backend, mobile, integrimet dhe kufiri i mbetur |
| --- | --- | --- | --- |
| PH-01 — View Authorized Medication Catalog | `products`, `product_revisions`, `inventory_units`, `unit_conversions`. Produkti joaktiv nuk krijon kërkesa. Rishikimi i vjetër mbetet i lexueshëm në histori. Testi PH-01 kontrollon dallimin e formës dhe fuqisë, lejet dhe konvertimet. | `catalog.read` dhe `catalog.manage` për administrim. `read_catalog`, `configure_product`, `publish_product`. | Endpoint dhe ndërfaqe katalogu. Burime terminologjie dhe katalogu i miratuar nga spitali në të ardhmen. |
| PH-02 — Create Authorized Pharmacy Request | `requests`, `request_items`, Care dhe Workflow. Mospërputhja pacient–episod, tenant-i i huaj, duplikati dhe aktori i paautorizuar refuzohen. Testet PH-02/03 dhe konkurenca me mbylljen kontrollojnë invarianten. | `request.create`, mjeku në ekip dhe departament. `create_request`, çelës i riprovimit. | Endpoint, formular dhe përzgjedhës i episodit. Kërkesa operative me sasi inventari. Kontrata e recetës mbetet e shtyrë. |
| PH-03 — Review Pharmacy Request | `item_reviews` dhe korrigjimi i lidhur te `request_items`. Testet PH-02/03 kontrollojnë aprovimin, sqarimin, refuzimin dhe versionin. | `request.review` me specializim aktiv. `review_item`. `correct_item` nga mjeku sipas kontekstit. | Inbox i farmacisë dhe trajtimi i sqarimit në aplikacion. Asnjë zëvendësim i produktit. |
| PH-04 — Verify Medication Availability | `stock_balances`, loti, vendndodhja dhe kufizimet. Testet kontrollojnë sasitë e ndara dhe përjashtimet. | `inventory.read` në vendndodhje. `read_availability`, `verify_inventory`. | Projeksion dhe paraqitje e gjendjes. Saktësia fizike kërkon verifikim të veçantë. |
| PH-05 — Identify Eligible Medication Batch | `batches`, `batch_restrictions` dhe rishikimi i saktë. Testet kontrollojnë skadimin lokal, FEFO dhe rendin determinist. | `inventory.read` për pamje dhe `stock.reserve` për përzgjedhje transaksionale. | Tregim i loteve të përzgjedhura. Politikat e lotit, feed-i i recall dhe skanimi i jashtëm mbeten të shtyra. |
| PH-06 — Reserve Required Stock | `stock_reservations` dhe bilanci. Testet kontrollojnë lotet e shumta, rezervimin e pjesshëm, rollback dhe konfliktin mes rezervimeve. | `stock.reserve` dhe `stock.release` për profesionistin e caktuar. `reserve_stock`, `release_stock`. | Endpoint, UI dhe paraqitje e mungesës. Skadimi i rezervimeve dhe rikuperimi pas përgatitjes presin politikë të miratuar. |
| PH-07 — Prepare Authorized Medication Request | `preparations`, `preparation_allocations` dhe Workflow. Testet refuzojnë sasi dhe lote të pasakta ose gjendje të bllokuara. | `preparation.record` me caktim e specializim. `prepare_item`. | UI për regjistrim të evidencës njerëzore. Skanimi, përgatitja fizike dhe procedurat klinike mbeten të veçanta. |
| PH-08 — Verify Prepared Request | `preparation_verifications` dhe verifikimi i Workflow. Testet provojnë ndarjen e detyrave, vendimin negativ dhe mosripërdorimin në një version të ri. | `preparation.verify` me specializim dhe aktor tjetër. `verify_preparation`. | Endpoint i vendimit dhe UI i verifikuesit. Verifikimi i licencës kërkon kontratë të miratuar. |
| PH-09 — Confirm Medication Handover | `handovers`, `handover_lines`, `handover_receipts`. Testet provojnë debit të vetëm, marrës të saktë, pranim dhe mospërputhje. | `handover.issue` nga i caktuari, `handover.receive` nga marrësi i emërtuar. `issue_item`, `confirm_handover`. | Endpoint i lëshimit dhe UI e marrësit. Politika e rikuperimit të mospërputhjeve dhe administrimi klinik kërkojnë miratime të veçanta. |
| PH-10 — Record Inventory Transaction | Dokumentet dhe rreshtat e regjistrit, bilanci dhe rakordimi. Testet kontrollojnë pranim, transferim atomik, sasi të sakta, rregullim dhe mosndryshueshmëri. | `inventory.receive`, `inventory.transfer`, `inventory.reconcile`, `inventory.adjust` dhe lejet sipas lëvizjes. | Endpoint dhe UI e inventarit. Blerja, faturimi, vlerësimi dhe procedurat fizike mbeten të shtyra. |
| PH-11 — Process Authorized Return | `return_receipts`, lëshimi fillestar dhe karantina. Testet provojnë kufirin, lotin, izolimin, përsëritjen dhe kthimin pas mbylljes së episodit. | `return.record` në departamentin e dorëzimit dhe një vendndodhje karantine. `record_return`. | UI për referencën e lëshimit dhe evidencën. Ripërdorimi dhe procedura fizike e asgjësimit kërkojnë politika. |
| PH-12 — Cancel Pharmacy Request | `request_items`, rezervimet dhe detyrat. Testet provojnë lirimin e autorizuar, varësitë, anulimin, konkurrencën me lëshimin dhe mbylljen me artikuj të përzier. | `request.cancel` për mjekun. `stock.release` për farmacistin e caktuar. `request.complete` për mbylljen e përgjegjësisë. | Endpoint dhe UI e anulimit. Përgatitja aktive dhe kujdestaria pas lëshimit kërkojnë rrugë të autorizuar rikuperimi. |
| PH-13 — Review Pharmacy Request History | Evidencë e pandryshueshme dhe e filtruar e Workflow, artikujt, lotet dhe kujdestaria. Testet provojnë historikun pas anulimit dhe kthimit, izolimin dhe mungesën e qasjes gjenerike. | `history.read` me kontekst të Care ose departamentit të farmacisë. `read_history`, `read_handover` dhe projeksionet e autorizuara. | Endpoint dhe UI e historikut. Raportet rregullatore, eksporti dhe sinkronizimi offline mbeten të shtyra. |

## Kërkesat e shtyra dhe kufizimet

- **Katalogu dhe autorizimi profesional**. Katalogë të miratuar nga spitali, terminologji, identifikues të jashtëm, licenca profesionale dhe qeverisje për substanca të kontrolluara.
- **Klinike**. Përkufizime dhe nënshkrime të recetës, e-prescribing, dozë, ndërveprime, kundërindikacione, alergji, zëvendësime dhe evidencë e pavarur e administrimit. Qasja e posaçme e farmacistit te versionet e lëshuara Lab/Radiology pret një qëllim dhe kontratë të miratuar.
- **Operacione fizike**. Rregullat e ruajtjes së prodhuesit, matja e temperaturës, numërimi fizik i verifikuar, barcode dhe serializimi. Datat e pjesshme, kohëzgjatja e rezervimit dhe skadimi automatik presin politika. FEFO fiks dhe loti i panjohur në karantinë zbatohen si rregulla të kësaj pakete.
- **Rikuperimi**. Trajtimi profesional i kujdestarisë së papërputhshme, zëvendësimi ose asgjësimi për përgatitjen aktive, rikthimi në stok dhe backorder/dispensing i pjesshëm mbeten të shtyra. Kur mungon kontrata, gjendja ruhet e pazgjidhur dhe debiti rutinë bllokohet.
- **Shkëmbimi i jashtëm**. Feed dhe raportim rregullator recall, lidhje me furnitorët, prokurim, vlerësim financiar, sisteme e-prescribing dhe farmacia e jashtme, politikat e dispozicionit dhe vlerësimi klinik dhe rregullator.
- **Aplikacioni dhe vendosja**. Endpoint-e Pharmacy, mobile, sinkronizim offline, publikim i outbox-it, njoftime reale, verifikim i performancës në ngarkesën reale dhe validim operacional e klinik mbeten jashtë provave sintetike. Backlog-u historik ruhet në dokumentet e paketave përkatëse.

## Parakushtet për P02.10.07 Nutrition Services

P02.10.07 kërkon autorizim dhe specifikim të vetin. Kundrejt kësaj baze, mund të ripërdorë IAM, Org, Care, Workflow, historinë, idempotencën dhe outbox-in. Para implementimit, duhet vendosur autoriteti i kërkesës ushqimore, konteksti pacient–episod, versionimi i menusë, sasia dhe njësitë, autorizimi për dietën dhe kujdestaria e dorëzimit. Çdo përdorim i ardhshëm i konceptit të stokut ose i të dhënave klinike duhet të ketë kontratë të veçantë për autoritetin, bllokimin, privatësinë, gjurmueshmërinë dhe integrimet. Pharmacy përdor sasi të produkteve farmaceutike me evidencën e vet. Kufizimet ushqimore, alergjitë dhe pajtueshmëria klinike kërkojnë përcaktim të miratuar.


## Migrimet dhe ruajtja e historikut

Prisma Migrate mban historikun në `hospitalflow_meta._prisma_migrations`. Instalimi nga zero krijon 15 migrime. Instalimi inkremental në fixture krijon më parë të 14 migrimet e P02.10.05, një pajisje me inspektim të liruar, një rezervim kohor radiologjik të konfirmuar dhe kërkesa Radiology/Lab. Testi kontrollon të njëjtat ID, fushat e pajisjes dhe rezervimeve, rreshtat e domeneve dhe checksum-et para, pas migrimit dhe pas përsëritjes. Përsëritja kthen `No pending migrations`. Krahasimi i Prisma me skemën e vendosur del pa diferencë. Kontrolli i PostgreSQL shqyrton veçmas RLS, privilegjet, FK të përbëra, indekset e pjesshme dhe trigger-at e shtyrë që Prisma nuk i përshkruan plotësisht.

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

Të 14 SHA-256 paraprake u krahasuan me regjistrat e paketave të mëparshme dhe me historikun e vendosjes. [P02.10.03](equipment-and-maintenance.md#historiku-dhe-sha-256) · [P02.10.04](laboratory-coordination.md#migrimet-dhe-skedarët) · [P02.10.05](radiology-coordination.md).

## Regjistri i validimit më 4 dhjetor 2026

Mjedisi përdori PostgreSQL 18.0 në loopback, Node.js 24.22.1, npm 11.19.1 dhe Prisma CLI, Client e Adapter PG 7.10.1. Inventari i katalogut PostgreSQL konfirmoi **192 tabela të domenit**, **23 role**, **283 leje**, **622 lidhje rol–leje** dhe **41 funksione Pharmacy të ekspozuara për runtime**. Namespace-i i ri është `hospitalflow_pharmacy`, me **22 tabela**, 12 tipe enum, nëntë indekse të deklaruara (katër të pjesshme) dhe 22 politika të mohimit të qasjes së drejtpërdrejtë. Indekset e PK dhe UNIQUE janë shtesë e nëntë indekseve të deklaruara.

| Komanda ose veprimi real | Kodi i daljes | Prova |
| --- | ---: | --- |
| `npm.cmd run prisma:validate` | 0 | Skema e vlefshme. |
| `npm run prisma:generate` (prebuild, pretest, pretest:db, pretest:e2e) | 0 | Client 7.10.1 i gjeneruar me modelet Pharmacy. |
| `npm.cmd run build` | 0 | Ndërtimi NestJS. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh, `src/` dhe `test/`. |
| `node node_modules/typescript/bin/tsc --noEmit` në `backend/` | 0 | TypeScript backend. |
| `node node_modules/typescript/bin/tsc --noEmit` në `mobile/` | 0 | TypeScript mobile. |
| `npm.cmd test` | 0 | 20 njësi, 3 skedarë. |
| `npm.cmd run test:e2e` | 0 | 5 E2E, 1 skedar. |
| `npm.cmd run test:db -- --exclude '**/pharmacy.db-spec.ts' --reporter=default --reporter=json` | 0 | 339 regresione PostgreSQL, 14 skedarë. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts test/database/pharmacy.db-spec.ts --reporter=default --reporter=json` | 0 | 31 teste Pharmacy, 49,822 ms për fixture (1,391 ms vendosje inkrementale), 4,667.1 ms shuma e kohëve të rasteve. |
| `prisma migrate deploy` në instancën e re, `prisma migrate deploy --config <fixture>` për historikun paraprak dhe `prisma migrate deploy` për ngritje e përsëritje | 0 | 15 nga zero, 14 + 1 inkremental dhe pastaj asnjë migrim në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Pa diferencë me skemën e vendosur. Kontrolli përdori vetëm datasource të fixture. |
| `Get-FileHash -Algorithm SHA256` | 0 | Përputhen të 14 checksum-et historike. |
| `npm.cmd run prepare:runtime -- <dosja e përkohshme>`, `npm.cmd ci --omit=dev --no-audit --no-fund`, `node --input-type=module` | 0 / 0 / 0 | Artefakti ngarkoi Client-in, adapter-in dhe modelet Pharmacy pa mjetet e zhvillimit. `/health` ktheu 200. `/health/ready` ktheu 503 kur databaza e caktuar ishte qëllimisht e paarritshme në loopback. |
| `npm.cmd audit --json` | 0 | 0 gjetje, regjistri zyrtar npm. |
| `npm.cmd audit --omit=dev --json` | 0 | 0 gjetje, regjistri zyrtar npm. |
| `git diff --check`, `git status --short --branch` | 0 / 0 | Kontroll kaloi. Dega `feature/hospitalflow-one-architecture` me ndryshimet lokale ekzistuese. |

Raporti JSON nga Vitest shkruhet në një skedar të përkohshëm dhe përdoret për të mbledhur kohëzgjatjen e rasteve. Vendosja e cluster-it dhe e migrimeve matet veçmas nga ekzekutimi i rasteve. Gjithë koha e suite-s përfshin përgatitjen, pastrimin, proceset Prisma dhe paralelizmin. Matja e performancës në prodhim kërkon një mjedis të veçantë.

### Dështimet e vërejtura dhe korrigjimet

| Gjetja | Korrigjimi dhe prova pasuese |
| --- | --- |
| Vendosja fillestare e migrimit doli me kod 1. Emri `position` në `RETURNS TABLE` nuk u pranua nga parser-i. | Projeksioni përdor emrin `item_position`, duke ruajtur kolonën fizike. |
| Vendosja pasuese doli me kod 1 dhe Prisma raportoi transaksionin e abortuar. Diagnostikimi `psql -X -v ON_ERROR_STOP=1` identifikoi `permissions_code_check`. | `pharmacy.stock.location.manage` ndjek konventën e IAM. Kontrolli nga zero dhe migrimi inkremental kaluan. |
| Run-i fillestar i Pharmacy kishte 25 kalime dhe 4 dështime. Rrjedha e kthimit dhe konfirmimit merrnin bllokimet e prindit dhe dorëzimit me rend të kundërt. Tri pritshmëri të fixture përdornin pamjen e gabuar të Workflow, numrin e gabuar të FK-ve të lotit dhe etiketën e gabuar të rezervimit pas rollback. | Kthimi merr bllokimin Workflow/Pharmacy para lokacionit, lotit dhe dorëzimit. Testi ruan refuzimin e pamjes gjenerike edhe për përdoruesin me leje të posaçme, kontrollon katër FK specifike dhe provon ruajtjen e gjendjes `RESERVED`. Skenarët konkurues dhe rollback kaluan pas korrigjimit. |
| Auditimet nga sandbox-i i kufizuar dolën me kod 1. Instalimi i runtime me `--offline` doli me kod 1, `ENOTCACHED`. | Auditimet vetëm-lexim dhe instalimi i artefaktit me qasje të autorizuar në npm kaluan. Katalogu i varësive dhe lockfile-i nuk kërkuan ndryshim për këtë paketë. |

### Skedarët e paketës

- Të rinj. `backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql`, `backend/test/database/pharmacy.db-spec.ts`, `docs/architecture/pharmacy-coordination.md`.
- Të përditësuar. `backend/prisma/schema.prisma`, `backend/prisma/migrations/README.md`, `backend/test/database/postgres-fixture.ts`, `docs/architecture/overview.md`, `AGENTS.md` (§31).
- Pritshmëritë për historikun e migrimeve u përditësuan në testet `hospital`, `care`, `workflow`, `coordination`, `appointment`, `ambulance`, `emergency`, `cleaning`, `transport`, `equipment`, `laboratory` dhe `radiology`. Skenarët funksionalë historikë mbeten të pranishëm. Ndryshimet e tjera lokale nuk janë pjesë e P02.10.06.

### Ekzekutimi përfundimtar

`npm.cmd run test:db -- --reporter=default --reporter=json "--outputFile.json=<raport i përkohshëm>"` doli me kod **0** në gjendjen përfundimtare të kodit. Kaluan **370 nga 370** raste PostgreSQL në **15** skedarë. Koha e plotë e suite-s ishte **319.85 s**. Në të njëjtin ekzekutim, përgatitja e fixture Pharmacy mori **53,822 ms**, përfshirë **1,707 ms** për vendosjen inkrementale. Shuma e kohëzgjatjeve të 31 rasteve Pharmacy ishte **5,402.9 ms**. Rasti që kontrolloi përsëritjen dhe ruajtjen e historikut zgjati **1,324 ms**. Me 20 raste unitare dhe 5 E2E, inventari i përgjithshëm është **395 kalime, 0 dështime, 0 raste të anashkaluara**. Të **364** rastet historike vazhdojnë të kalojnë.

| Fusha e provuar | Rezultati i vëzhguar |
| --- | --- |
| Bilanci, rezervimi, debitimi dhe krediti | Bilanci u rakordua me regjistrin dhe rezervimet. Transferimi konkurrues dhe përzgjedhja e loteve nuk e tejkaluan stokun. Riprovimet e lëshimit dhe të kthimit ruajtën një lëvizje të vetme për operacion. |
| Kujdestaria dhe historia | Pranimi nga marrësi i emërtuar nuk krijoi hyrje të re stoku. Mospërputhja mbajti detyrën të pazgjidhur. Kthimi pas mbylljes së episodit ruajti debitin fillestar dhe kreditoi vetëm karantinën. |
| Kufizimi dhe rakordimi | Stoku i kufizuar, i skaduar ose me datë të panjohur u përjashtua nga përzgjedhja e zakonshme. Recall-i, mungesa nën rezervim dhe aprovimi paralel ruajtën përgatitjen dhe përgjegjësinë kur procesi ishte aktiv. |
| Konkurrenca dhe rollback | U provuan marrja dyfishe, rezervimet paralele, transferimi, recall-i, përgatitja dhe verifikimi, anulimi dhe lëshimi, pranimi dhe kthimi, numërimi dhe mbyllja e episodit. Dështimi i detyruar zhbëri së bashku regjistrimin e lëshimit, ndryshimin e gjendjes, mbylljen e rezervimit, auditin, outbox-in dhe pretendimin e idempotencës. |
| Izolimi dhe migrimet | U verifikuan mohimi ndërspitalor, konteksti i Care, verifikimi i roleve aktive, izolimi i identitetit në pool, RLS me grant provues, mbrojtja e auditit dhe privilegjet. Historia e pajisjeve, Laboratorit dhe Radiologjisë u ruajt. `auth` dhe `public.kerkesat_pastrimit` munguan në skemën e sapomigruar të fixture. |
