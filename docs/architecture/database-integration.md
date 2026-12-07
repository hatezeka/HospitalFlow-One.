# P02.12 — Integrimi dhe validimi përfundimtar i databazës

## Fusha e P02

Baza e përbashkët PostgreSQL, modeli Prisma dhe kontratat SQL mbulojnë 17 hapësira emrash të domenit. P02.12 korrigjon autorizimin me snapshot të vjetruar dhe lidh eventet e koordinimit klinik me dorëzimin ekzistues të eventeve. Migrimi i 18-të është shtesë SQL. Ai ruan 243 tabelat, 23 rolet IAM, 338 lejet dhe 776 hartëzimet e roleve.

Katalogu i gjeneruar nga databaza e vendosur dokumenton 405 funksione të ekzekutueshme nga runtime, 9 nga worker-i dhe 4 nga sinkronizuesi IAM. Numrat përfshijnë helper-at që runtime mund t’i ekzekutojë, veçanërisht evaluatorët e RLS. Katalogu liston tipat, pronësinë, privilegjet sipas tabelës ose kolonës, FK-të ndërmjet skemave dhe 261 politikat RLS. `hospitalflow_meta` mban tabelën e Prisma Migrate. `hospitalflow_extensions` mban objekte të infrastrukturës dhe përjashtohet nga numërimi i domenit. [Katalogu PostgreSQL dhe kontratat](database-operation-manifest.json).

Vendimet e paketave dhe identifikuesit e tyre qëndrojnë në dokumentet burimore. Use case i MVP-së lidhet me modelin dhe me dokumentacionin e projektit. Katalogët shtesë të propozuar P02 identifikojnë aftësi inxhinierike dhe kufijtë e provave. [Harta e MVP-së](../../HARTA.md), [modeli i MVP-së](../../MODELI.md), [pajtueshmëria dhe kalimi i pastrimit](cleaning-compatibility.md).

## Harta e domeneve dhe autoriteti i të dhënave

Kolona e autorizimit përmbledh kriteret e domenit. Katalogu ruan lejet e plota, grant-et dhe politikat efektive. FK-të e përbëra tregojnë kufirin që zbatohet në databazë. Referencat ndërspitalore te Emergjenca ruajnë veçmas spitalin burim dhe spitalin pritës.

| Paketa dhe namespace | Autoriteti dhe çelësat | Varësitë dhe kufiri i veprimit | Audit dhe outbox |
| --- | --- | --- | --- |
| P02.01 `hospitalflow` | `hospitals`, ID e spitalit, statusi, timezone | Pronari administron rrënjën e tenant-it. Statusi aktiv kontrollohet nga kontratat e autorizimit. | Metadata e rreshtit. [Hospital](database-foundation.md) |
| P02.02 `hospitalflow_iam` | Identitet i aplikacionit, anëtarësi spitalore, role dhe leje | Subjekti i verifikuar nga backend-i, anëtarësia dhe roli me scope spitalor. Principal i dedikuar për sinkronizim. | `authorization_events`. [IAM](identity-authorization.md) |
| P02.03 `hospitalflow_org` | Ndërtesa, kat, departament, repart, dhomë, shtrat dhe caktim dhome | Kompozite spitalore për topologjinë dhe caktimet. Grant-et direkte administrohen me RLS. | `organization_events`. [Organization](hospital-organization.md) |
| P02.04 `hospitalflow_care` | Pacient, episod, vendndodhje, ekip, staf dhe caktime | Spital, anëtarësi, identitet pacienti, episod dhe topologji Organization. Lidhja e llogarisë dhe verifikimi përdorin principalin e besuar. | `care_events`. [Care](patient-staff-foundation.md) |
| P02.05 `hospitalflow_workflow` | Kërkesa, detyra, varësia, caktimi, verifikimi, eskalimi dhe idempotenca | IAM, Organization dhe Care. Kërkesa mban lidhjen me tenant-in dhe, sipas kategorisë, pacientin e episodin. | `workflow_events` dhe `outbox`. [Workflow](shared-workflow.md) |
| P02.06 `hospitalflow_coordination` | Rishikim, version përgjigjeje, sqarim, konfirmim dhe ndjekje | Kërkesë infermierore, detyrë mjeku, aktor origjinal, Care aktiv dhe lejet e funksionit. | Prodhuesi `coordination.event` në Workflow. [Koordinimi](clinical-coordination.md) |
| P02.07 `hospitalflow_appointments` | Katalog profesional, orare, përjashtime, booking dhe pritje | Profesionistë nga Care, departament, pacient i lidhur për vetëshërbim ose recepsion i autorizuar. Vizita përdor lifecycle-in e vet. | `appointment.*` në Workflow. [Vizitat](appointment-scheduling.md) |
| P02.08 `hospitalflow_ambulance` | Flotë, ekuipazh, turn, evidencë, destinacion, mision dhe dorëzim | Ekuipazh aktual, automjet dhe kufij të misionit në spitalin dërgues. Aftësitë dhe inspektimet e flotës janë evidencë operacionale. | `ambulance.*` në Workflow. [Ambulanca](ambulance-management.md) |
| P02.09 `hospitalflow_emergency` | Rasti, granti pritës, ekipi, gatishmëria, transferimi dhe mesazhet e misionit | Ambulance, Organization, Care dhe Workflow. Grant-i lidhet me misionin dhe revizionin e destinacionit. | `emergency.*` në Workflow. [Emergjenca](emergency-coordination.md) |
| P02.10.01 `hospitalflow_cleaning` | Vendndodhja, checklist, evidenca e pastrimit, tentativa dhe ripunimi | Workflow dhe topologjia Organization. Konteksti operacional dhe kontrolli i kërkesës së menaxhuar mbrojnë funksionet e specializuara. | `cleaning.*` dhe evidenca lokale. [Pastrimi](cleaning-and-hygiene.md) |
| P02.10.02 `hospitalflow_transport` | Plani i lëvizjes, pickup, dorëzimi, kthimi dhe përjashtimi | Care, Workflow, Cleaning, Equipment dhe rezervimi i dhomës së Emergjencës. Transferimi i përhershëm kërkon veprimin Care. | `transport.*` dhe prova të detyrave. [Transporti](internal-patient-transport.md) |
| P02.10.03 `hospitalflow_equipment` | Pajisja fizike, kushti teknik, rezervimi kanonik dhe mirëmbajtja | Organization, Workflow, Transport, Laboratory dhe Radiology. Rezervimet përdorin të njëjtin identitet të pajisjes dhe mbrojnë zënien aktive. | `equipment.*` dhe historia e inspektimit. [Pajisjet](equipment-and-maintenance.md) |
| P02.10.04 `hospitalflow_laboratory` | Porosia, mostra, kujdestaria, përpunimi, versioni dhe publikimi | Care, Workflow, Transport dhe Equipment. Publikimi kërkon verifikimin e saktë nga profesionist i autorizuar. | `laboratory.*`, custody history dhe outbox. [Laboratori](laboratory-coordination.md) |
| P02.10.05 `hospitalflow_radiology` | Ekzaminimi, orari, studimi, raporti dhe publikimi | Care, Workflow, Transport dhe Equipment. Kthimi i pacientit dhe raporti ruajnë prova të ndara. | `radiology.*` dhe outbox. [Radiologjia](radiology-coordination.md) |
| P02.10.06 `hospitalflow_pharmacy` | Katalog, lot, ledger, balancë, rezervim sasie dhe kujdestari | Care, Workflow dhe Organization. ID, revizion, njësi, lot dhe vendndodhje ruhen në secilin veprim autorizimi. | `pharmacy.*` dhe ledger autoritativ. [Farmacia](pharmacy-coordination.md) |
| P02.10.07 `hospitalflow_nutrition` | Dieta, evidenca e alergjisë, menuja, kapaciteti dhe kujdestaria e porcionit | Care, Workflow, Organization dhe prania faktike sipas Transport. Rezervimi dhe evidenca e ushqimit lidhen me revizionin. | `nutrition.*` dhe evidenca e alokimit. [Ushqyerja](nutrition-services.md) |
| P02.11 `hospitalflow_communication` | Regjistër eventesh, politikë, marrës, inbox, lease, mesazhe dhe audit i deleguar | Outbox-i, IAM, Care, Workflow, burimi i domenit dhe granti specifik i Emergjencës. Worker-i ka vetëm kontratat e posaçme. | Audit në tabelën autoritative Workflow. [Komunikimi](communication-notifications-audit.md) |

## Vendimet e implementuara në P02.12

- **Revokimi IAM.** Në bazën me 17 migrime, një recepsionist i revokuar pas marrjes së snapshot-it `REPEATABLE READ` mund të regjistronte një pacient sintetik në transaksionin e vjetër. Ndryshimi i `has_hospital_permission` përdor lock mbi grant-in efektiv, profilin, anëtarësinë dhe spitalin kur snapshot-i është fiks. PostgreSQL refuzon ndryshimin e vjetruar me konflikt serializimi. Evaluatori refuzon një snapshot fiks read-only, ku marrja e këtyre lock-eve nuk është e mundur. `READ COMMITTED READ ONLY` vazhdon të mbështetet. [PostgreSQL 18 transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html).
- **Handoff nga outbox-i.** `pending_event_handoffs(h,max_rows)` liston 1–100 evente të pazgjidhura për spitalin që ka autorizuar worker-in. Projekton vetëm event ID, lloj, version dhe kohë. Marrja e listës mund të përsëritet. `materialize_event` kontrollon eventin, tenant-in, autoritetin e marrësit dhe deduplikimin. Publikimi në transport dhe evidenca e dorëzimit kanë kontrata të pavarura. Çdo përdorues i runtime-it dhe çdo worker jashtë grant-it refuzohet.
- **Koordinim i saktë.** `coordination.nursing.assigned` është event i dedikuar i ofertës infermierore në `PATIENT_ASSISTANCE`, me ID-në e caktimit ekzistues. Tri përshtatje të tjera përdorin eventet e mëparshme të review-it dhe versionit të përgjigjes. Vetëm punonjësi me ofertë të vlefshme dhe ekip Care aktual merr eventin. Përgjigjja i takon infermierit origjinal me caktim të pranuar. Një version i zëvendësuar kthen `NO_RECIPIENT` para materializimit. Të katër kontratat përdorin politikë të veçantë vetëm `IN_APP`. Aktivizimi kërkon administratorin e spitalit. ACK-u i njoftimit nuk krijon ACK klinik.
- **Provisionimi i provave.** Fixture-a krijon worker-in me `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`. Kontrollon PostgreSQL 18, adresën, portën, databazën administrative dhe direktorinë e klasterit të vet. Riekzekutimi ruan principalin me të njëjtat atribute dhe pa anëtarësi rolesh. Lejimi ose revokimi i një spitali kryhet me funksionin ekzistues të mirëmbajtur nga administratori. Kredencialet janë sintetike, të krijuara për çdo klaster dhe jashtë source code.

## Cikli i episodit dhe mbyllja

Cikli i integruar përdor të njëjtin pacient dhe episod nga regjistrimi dhe verifikimi i lidhjes deri te caktimi i shtratit, rishikimi infermier–mjek, dizpozicioni i autorizuar laboratorik dhe kujdestaria e Nutrition. Provat klinike të testit janë zgjedhje të shprehura nga aktorë sintetikë. Cikli i plotë i rezultateve të publikuara dhe korrigjuara verifikohet gjithashtu nga suite-at e Laboratory dhe Radiology.

| Përgjegjësia | Kur lejohet mbyllja | Kur bllokohet dhe çfarë ruhet |
| --- | --- | --- |
| Care dhe shtrati | Lirimi i vendndodhjes nga Care dhe kalimi i autorizuar i statusit | Vendndodhja aktive bllokon. Mbyllja përfundon caktimet e ekipit dhe ruan çdo interval e aktor. |
| Detyrat infermierore | Kërkesa dhe detyrat e kërkuara kanë marrë dizpozicion | Kërkesa e hapur bllokon. Pranimet, eskalimet dhe historiku i detyrës ruhen. |
| Rishikimi mjekësor | Versioni efektiv i përgjigjes konfirmohet dhe detyrimet e miratuara kryhen | Sqarimi, rishikimi, ndjekja ose eskalimi i pazgjidhur pengojnë mbylljen e rrjedhës. |
| Vizitat | Statusi i booking-ut administrohet në Appointment | Statusi i vizitës nuk e mbyll episodin Care. Rregullat operative të lidhjes me mbylljen mbeten për fazën e miratuar. |
| Pastrimi | Kërkesa operacionale ka cikël të pavarur | Evidenca e pastrimit vlen për përdorimin e dhomës sipas politikës. Shtrati lirohet nga Care. |
| Transporti i përkohshëm | Dorëzimi dhe kthimi i detyrueshëm janë zgjidhur sipas rrjedhës | Lëvizja aktive dhe kërkesat e hapura mbajnë përgjegjësinë. Shtrati origjinal vazhdon të jetë i caktuar derisa Care vepron. |
| Transferimi i përhershëm | Dorëzimi dhe autorizimi Care ndryshojnë vendosjen në mënyrë atomike | Përplasja për shtrat ose dështimi rikthen vendosjen origjinale. |
| Përpunimi dhe rezultatet Lab | Çdo artikull ka publikim të verifikuar ose anulim të shprehur; korrigjimet kanë dizpozicion | Porosia ose korrigjimi aktiv bllokon rrjedhën. Versionet, kujdestaria dhe ngjarjet ruhen. Përjashtimet për rezultate të vonuara presin miratim. |
| Ekzaminimi dhe raporti Rad | Puna dhe detyrimet e kërkesës zgjidhen, përfshirë raportin ose anulimin e autorizuar | Ekzaminimi, raporti i papublikuar ose korrigjimi i pazgjidhur mbrohen. Transporti i kthimit dhe publikimi mbeten veprime të pavarura. |
| Pharmacy | Artikujt, përgatitja dhe kujdestaria e dhënies kanë evidencën e kërkuar | Përgatitja, alokimi ose kujdestaria e pazgjidhur mbajnë kërkesën të hapur. Ledger-i dhe provat e kthimit ruhen. |
| Nutrition | Porcionet dhe pranimet kanë dizpozicion të vlefshëm | Përgatitja, çështja e sigurisë ose kujdestaria e papërfunduar bllokon. Kapaciteti nuk rikthehet automatikisht pas përgatitjes. |
| Emergjenca | Pranimi autorizon transferimin dhe krijon ose lidh episodin e pritësit. Misioni dhe rasti zgjidhen sipas lifecycle-it të tyre. | Transferimi në pritje, mbështetja dhe përgjegjësia aktive bllokojnë përfundimin e misionit. Episodi pritës ruan statusin Care të vetin. |

Kufizimi në databazë mbron përgjegjësinë dhe historikun sintetik. Vendimet për dalje fizike, rikuperim klinik të jashtëzakonshëm dhe delegim trajtohen në proceset e autorizuara të spitalit.

## Kontratat e njoftimit dhe trajtimi i eventeve

| Prodhuesi | Evente të mbështetura | Sjellja dhe kufijtë |
| --- | --- | --- |
| Workflow | `task_assignments.created`, `service_requests.created` | Caktim operacional i vlefshëm dhe krijimi nga pacienti i verifikuar në kontekstin e asistencës. |
| Koordinimi | `coordination.nursing.assigned`, `coordination.review.created`, `coordination.response.submitted`, `coordination.response.amended` | Katër kontrata të reja v1. Caktimi, review-i dhe versioni efektiv identifikohen nga burimi. Opsionet e politikës kufizohen në `IN_APP`. |
| Laboratory | `laboratory.result.released`, `laboratory.result.important_notice` | Resource ID i publikimit dhe ID e versionit nga auditi i autorizuar. Versionet e korrigjuara përdorin publikimin e tyre. |
| Radiology | `radiology.report.released`, `radiology.report.important_notice` | Versioni i saktë nga outbox-i dhe rekordi i publikimit. Raporti klinik lexohet nga domeni. |
| Emergency | `emergency.communication.recorded` | Vetëm projeksioni për marrësin me grant të saktë të misionit dhe destinacionit. Pre-arrival vazhdon me kontratën native P02.09. |
| Nutrition | `nutrition.request.context_changed` | Të caktuarit aktivë të kujdesit me leje për Nutrition. Kufizimet dhe alergjitë qëndrojnë te burimi. |
| Pharmacy dhe Emergjenca | `pharmacy.inventory.batch_restricted`, `emergency.communication.available`, `emergency.incoming.offered` | Vetëm gjurmim. Recall lind nga vendimi i autorizuar i Pharmacy. Marrësit dhe rruga ndërspitalore për recall kërkojnë qeverisje. |
| Appointment, Transport, Equipment dhe evente të tjera | Burimet ekzistuese, përfshirë ndryshimet e vizitës, ofertat e transportit dhe kufizimet teknike | Audit ose outbox i ruajtur. Regjistri kthen `UNSUPPORTED` kur mungon kontrata. Politikat dhe rolet për këto njoftime kërkojnë kërkesa të miratuara. |

Regjistri ka **12 kontrata të materializueshme** dhe **3 vetëm për gjurmim**. `NO_POLICY` identifikon mungesën e politikës aktive ose eventin vetëm për audit. `SUPPRESSED` dallon preferencën opsionale. `NO_RECIPIENT` ruan mungesën e një marrësi aktual. `INVALID_CONTEXT` shënon mospërputhjen e burimit. `MATERIALIZED` identifikon një shkrim të suksesshëm të renditjes, marrësve dhe punëve të lejuara. Historia e vlerësimit është append-only.

## Renditja e lock-eve dhe dështimet

Rendi i tabelës përshkruan kontratat ekzistuese dhe pikat e vëzhguara në provat e mbylljes, rezervimit, revokimit dhe dorëzimit. Thirrjet e domenit mbeten njësitë e transaksionit. Rrjedhat me disa vendime njerëzore kryhen në operacione të veçanta.

| Rrjedha | Kufiri i serializimit | Gjendja e ruajtur në konflikt |
| --- | --- | --- |
| Care dhe mbyllja | Rreshti i episodit, guard-i për kërkesat e hapura dhe versioni i vendosjes. Krijimi i kërkesës regjistron ndryshimin e episodit për snapshot-et fikse. | Asnjë mbyllje ose ndryshim vendosjeje i pjesshëm. |
| Workflow dhe koordinimi | Parent-i i kërkesës përpara mutacioneve të detyrave. Caktimi, konteksti Care, rishikimi dhe varësitë kontrollohen sipas operacionit. | Dështimi ruan detyrën, review-in efektiv, outbox-in dhe çelësin e lidhur. |
| Cleaning dhe Transport | Vendndodhja, kërkesa e transportit, politika e vlefshme e pastrimit, rezervimi i hapësirës dhe përgjegjësia aktive e lëvizjes | Evidenca e vjetër ose negative, një shtrat i zënë ose një grant i skaduar bllokojnë tranzicionin. |
| Equipment | Porta kanonike e pajisjes, intervalet me constraint përjashtimi dhe kontrolli i okupimit aktiv | Përplasja ruan rezervimin fillestar. Kufizimi teknik nuk çliron përdorimin fizik. |
| Laboratory dhe Radiology | Episodi dhe kërkesa e domenit rreth planit, pajisjes, provës dhe versionit. Çdo publikim ose korrigjim merr versionin e vet. | Mbeten rreshtat e saktë, dëshmia e verifikimit dhe versionet e zëvendësuara. |
| Pharmacy | Porta e kërkesës ose dorëzimit para vendndodhjes, batch-it dhe balancës. Radha e stokut dhe kufizimet shoqërojnë shkrimin në ledger. | Konflikti i sasisë ose revokimi s’krijon debit, kredit, rezervim ose transferim të dyfishtë. |
| Nutrition | Konteksti i pacientit dhe episodi, parent-i Workflow, pastaj slot-i dhe kapaciteti sipas operacionit | Një kufizim i ri invalidoi përdorimin e kontekstit të vjetër pa ricikluar automatikisht alokimin. |
| Emergency | Porta e dërguesit dhe e revizionit të ambulancës, më pas pritësi, revizioni i tij dhe granti. | Devijimi ose revokimi mbyll përdorimin e grant-it të vjetër. |
| Materializimi | Grant-i i worker-it, lock këshillues sipas eventit, politika dhe marrëdhënia e burimit. Për ofertat e koordinimit, parent-i Workflow stabilizon assignment-in dhe përgjigjen efektive. | Replay jep të njëjtin rezultat dhe shkrimet e pakryera zhduken bashkë. |
| Dorëzimi | Job-i nën lock të rreshtit, `SKIP LOCKED` gjatë claim-it, token-i i qirasë dhe konteksti aktual | Token-i i vjetër refuzohet. Rezultati i pasigurt kërkon rakordim. |
| IAM | Snapshot i fiksuar mban të kyçur grant-in efektiv, anëtarësinë, profilin dhe spitalin që e justifikojnë. | Autorizimi i freskët refuzon revokimin e komituar. Lock-u i nisur më parë serializon revokimin me veprimin aktiv. |

`40001` kërkon transaksion të ri. Për konflikt versioni duhet rilexim përpara vendimit të ri. `40P01` mund të rimerret në një transaksion të ri me kufij, dhe një dështim i riprodhueshëm hetohet. `23505` me payload tjetër, `23P01` për interval ose shtrat, `23503` për referencë të gabuar dhe `23514` për lifecycle nuk zgjidhen me retry identik. `42501` kërkon verifikim të ri të autorizimit. Provat e P02.12 nuk shtuan afatet e lock-ut të databazës për të mbuluar konfliktet.

## INT-01–INT-25

Katalogu INT është i propozuar nga P02.12. Secila rresht lidh provën e transaksionit me actor-in dhe kufirin negativ. “Regresion” përdor rastet e verifikuara të paketave të mëparshme në ekzekutimin e plotë. Rreshtat me provë shtesë përmendin skedarin që e implementon.

| ID | Parakushti, aktori dhe operacioni | Prova e pranimit dhe kufiri |
| --- | --- | --- |
| INT-01 | Spital aktiv, IAM, regjistrues Care dhe identitet i besuar | Prova e sintetikës së përsëritshme, lidhjes së pacientit dhe caktimit Care. Refuzohen profile, role e referenca të papërshtatshme. `identity`, `care` dhe `database-integration`. |
| INT-02 | Pacient i lidhur, infermier i caktuar dhe mjek aktiv | Oferta, ekzekutimi, review-i, përgjigjja, ACK-u dhe ndjekja kryhen në kontratat autoritative. Përgjigjja pa konfirmim bllokon përfundimin. `coordination`, `nutrition`. |
| INT-03 | Pacient i verifikuar, recepsion, mjek dhe orar aktiv | Booking, mbërritje dhe konsultë ruajnë episodin Care. Anulimi dhe konfliktet e orarit ruhen. Regresion `appointment`. |
| INT-04 | Dispeçer, mjek i nominuar, ekuipazh dhe ekip pritës | Skenar i ri nga klasifikimi, caktimi dhe pre-arrival deri te dorëzimi, transferimi, rikuperimi dhe mbyllja. Përfundimi para transferimit refuzohet. `emergency`. |
| INT-05 | Destinacion i rishikuar dhe grant eksplicit | Granti i vjetër nuk projekton më misionin. Pritësi i autorizuar krijon episod të lidhur dhe identitet të përkohshëm sipas kufirit. Rrjedha lokale mbulohet nga regresioni `emergency`. |
| INT-06 | Vendndodhje fizike, politikë dhe pastrim efektiv | Evidenca e gabuar dhe më e re negative bllokojnë lëvizjen. Rezervimi i dhomës së Emergjencës bllokon pickup-in. `transport`, `cleaning`, `emergency`. |
| INT-07 | Transportues i caktuar dhe pajisje fizike e disponueshme | Rezervimi ekskluziv dhe kthimi i kërkuar. Gara e tranzicionit mban një okupim të autorizuar. `transport`, `equipment`, `radiology`. |
| INT-08 | Mirëmbajtës me kontekst dhe përdorim aktiv | Defekti, `UNKNOWN`, përplasja e intervalit dhe tejkalimi ruajnë përgjegjësinë e pajisjes. Regresion `equipment` dhe `radiology`. |
| INT-09 | Mjek dhe specialist Lab, porosi aktive, mostër dhe pajisje | Mostra, verifikimi dhe versioni i publikuar i saktë. Përfundimi gjenerik refuzohet edhe në ciklin e kombinuar. `laboratory`, `nutrition`. |
| INT-10 | Operator, transportues, mjek i autorizuar dhe ekzaminim | Interval, procedurë, studim, kthim dhe raport i pavarur. Dështimi i riplanifikimit ruan rezervimin. `radiology`. |
| INT-11 | Care i caktuar dhe staf Pharmacy me vendndodhje | Lot, verifikim i pavarur, debit, kujdestari, kthim, karantinë e rakordim. Gara mes kufizimit dhe alokimit ruan stokun. `pharmacy`. |
| INT-12 | Dietë dhe deklarime aktive, menu dhe kapacitet | Alergjia e re, kufizimi, lëvizja e pacientit, anulimi dhe kujdestaria ruhen. Skenari i përbashkët vërteton lirimin pas pranimit. `nutrition`. |
| INT-13 | Publikim Lab i autorizuar dhe ekip Care | Dy kontratat e P02.11 japin referencën ekzakte. Leximi, ACK-u dhe eskalimi nuk ndryshojnë konfirmimin Lab. `laboratory`. |
| INT-14 | Raport Radiology i verifikuar dhe ekip Care | Publikimi normal dhe ai i shënuar i rëndësishëm ruajnë versionin e saktë dhe refuzojnë stafin e palidhur. `radiology`. |
| INT-15 | Mesazh dhe grant destinacioni aktual | Projeksion minimal, refuzim pas revokimit, gare me lexim dhe pa punë jashtme. `emergency`, `communication`. |
| INT-16 | Farmacist i autorizuar regjistron recall | Handoff ruan rezultatin `NO_POLICY`. Asnjë notification ose ndryshim i `published_at`. `pharmacy`. |
| INT-17 | Kufizim Nutrition në kërkesë të ekipit aktual | Vetëm Care merr kontekst minimal. Ruhet kapaciteti dhe evidenca klinike e domenit. `nutrition`. |
| INT-18 | Profil, anëtarësi, rol, departament, ekip ose grant i revokuar | Provat ekzistuese kontrollojnë lexim, mutacion dhe replay. P02.12 shton role snapshot në `REPEATABLE READ` e `SERIALIZABLE` dhe reset të identitetit të sesionit. |
| INT-19 | Burim i komituar dhe materializim i anuluar | Handoff dhe auditi rikthehen bashkë. Retry ruan identitetin dhe `published_at`. `database-integration`, `communication`. |
| INT-20 | Regjistrim i vërtetë sintetik dhe shtrat i caktuar | E njëjta identitet dhe i njëjti episod për nursing, Lab dhe Nutrition. Kërkesat mbyllen, shtrati lirohet dhe ekipi përfundon. `nutrition`. |
| INT-21 | Dy spitale, runtime dhe worker jo-pronarë | Mospërputhja e tenant-it, ID e huaj dhe lidhjet e palejuara refuzohen. Konteksti i ngushtë Emergjencë mbulohet veçmas. `database-integration`, `care`, `emergency`. |
| INT-22 | Databazë bosh dhe bazë me 17 migrime e prova historike | Vendosje, 17 SHA-256, riekzekutim dhe Prisma diff. `hospital`, `database-integration`, `communication`. |
| INT-23 | Lidhje konkurruese dhe burime të përbashkëta | Një fitues për rezervim dhe lease. Rihapja e kërkesës, stokut ose kujdestarisë ruan kontrollet e versionit. `workflow`, `equipment`, `radiology`, `pharmacy`, `nutrition`, `communication`. |
| INT-24 | Klaster burim dhe klaster pritës sintetikë të veçuar | `pg_dump` dhe `pg_restore`, prova biznesi e pacienti, manifest, Prisma diff dhe runtime i kufizuar në rikthim. `database-integration`. |
| INT-25 | Runtime, worker dhe sync me privilegje minimale | Kontroll i plotë i katalogut, principal teknik pa role të tepërta, refuzim i leximit të tabelave. `database-integration` dhe testet RLS të domeneve. |

## Gjurmueshmëria e kërkesave të paketave

Ky indeks ruan identifikuesit dhe terminologjinë e dokumenteve të paketave. “DB” tregon veprim ekzistues në databazë dhe “provë” tregon ekzekutim sintetik. Katalogu i propozuar nuk ndryshon statusin e miratimit të një use case. Kërkesat klinike, operative, të API-së dhe mobile ruajnë statusin e regjistrit burimor.

| Burimi | Identifikuesit origjinalë dhe provat |
| --- | --- |
| MVP, Hospital, IAM, Organization dhe Care | Use case i pastrimit në HARTA dhe MODELI. Kriteret infrastrukturore, të identitetit, topologjisë, privatësisë dhe regjistrimit ruhen te [Hospital](database-foundation.md), [IAM](identity-authorization.md), [Organization](hospital-organization.md) dhe [Care](patient-staff-foundation.md). |
| Workflow dhe Doctor/Nurse | Gjurmueshmëria e detyrave, rishikimit, sqarimit, konfirmimit, ndjekjes dhe mbylljes qëndron te [Workflow](shared-workflow.md) dhe [Clinical Coordination](clinical-coordination.md). |
| Appointment | Kriteret për katalog, orar e recurrence, booking, reschedule, rezervim të përkohshëm dhe listë pritjeje qëndrojnë te [Appointment](appointment-scheduling.md). |
| Ambulance, Emergency Dispatch, Emergency Team | `AM-01`–`AM-24`, `EM-01`–`EM-12` dhe `ETC-01`–`ETC-15` ruajnë provat dhe kufijtë e miratuar të paketave. [Ambulance](ambulance-management.md), [Emergency Traceability](emergency-coordination-traceability.md). |
| Cleaning, Transport, Maintenance | `CL-01`–`CL-12`, `TR-01`–`TR-12`, `MT-01`–`MT-13`. [Cleaning](cleaning-and-hygiene.md), [Transport](internal-patient-transport.md), [Equipment](equipment-and-maintenance.md). |
| Laboratory, Radiology | `LB-01`–`LB-13`, `RD-01`–`RD-13`. [Laboratory](laboratory-coordination.md), [Radiology](radiology-coordination.md). |
| Pharmacy, Nutrition | `PH-01`–`PH-13`, `NT-01`–`NT-12`. [Pharmacy](pharmacy-coordination.md), [Nutrition](nutrition-services.md). |
| Communication, Notifications dhe Audit | `CN-01`–`CN-20`. Katalogu dhe provat plotësohen nga kontratat e reja të koordinimit dhe handoff-i i sipërm. [Communication](communication-notifications-audit.md). |
| Integrimi | `INT-01`–`INT-25` shënojnë skenarët teknikë dhe provat e P02.12 në matricën e mësipërme. |

## Regjistri i kërkesave të shtyra

Regjistrat në dokumentet burimore janë pjesë e këtij indeksi dhe ruajnë rreshtat e plotë të backlog-ut. Kategoritë më poshtë shënojnë varësitë ndërmjet paketave dhe provën e nevojshme. Statuset janë të shtyra, të pjesshme ose të bllokuara nga miratimi klinik dhe operacional.

| Paketa dhe kërkesa | Kufiri dhe sjellja e sigurt aktuale | Varësia, miratimi dhe prova e ardhshme |
| --- | --- | --- |
| Hospital/IAM, Supabase real, lidhja e profilit, mbyllja e sesionit dhe caktimet administrative | Identiteti testues hyn vetëm në transaksion sintetik. ACL-të dhe rolet e platformës ruhen. Rreziku i integrimit është identiteti ose tenant-i i atribuuar gabim. | P03, konfigurim i miratuar i ofruesit, rotacion kredencialesh dhe prova me hyrje, revokim, ripërdorim lidhjeje dhe mohim ndërspitalor. [IAM](identity-authorization.md) |
| Organization/Care, verifikimi profesional dhe licencat | Lejet lidhen me regjistrin dhe marrëdhënien aktive. Identiteti provues dhe roli nuk shërbejnë si provë profesionale. | P03/P06–P08, regjistër i autorizuar dhe prova për shtim, revokim e rotacion të licencës. [Care](patient-staff-foundation.md) |
| Care/Emergency, rakordimi i pacientëve dhe identiteteve të përkohshme | Rreshtat e burimit dhe pritësit përshkruajnë transferimin me identitete të veçanta kur kërkohet. | P06/P12/P13, qeverisje ndërspitalore dhe procedurë e verifikuar e rakordimit me prova historiku dhe refuzimi të ndeshjeve të gabuara. [Emergency](emergency-coordination-traceability.md) |
| Workflow dhe Clinical Coordination, API, delegimi, dokumentimi dhe njoftimi | Kërkohet aktor Care me detyrë dhe rol efektiv. ACK-u klinik dhe lifecycle-i i workflow-t ruajnë kuptimin e vet. | P05/P07/P08/P15, miratim për delegim profesional dhe prova për kontekst, veprime, gabime, revokim dhe ACK-un e saktë. [Workflow](shared-workflow.md), [Coordination](clinical-coordination.md) |
| Appointment, lidhja klinike e vizitës, kujtesat dhe klienti | Orari, rezervimi dhe statusi klinik trajtohen sipas kontratave vendase. | P09/P15/P16, role recepsioni dhe mjeku, sqarim i kufirit të episodit, kujtesa dhe skenarë të autorizuar të ndryshimit. [Appointment](appointment-scheduling.md) |
| Ambulance/Emergency, navigimi, GPS/ETA, telemetria, gatishmëria dhe protokollet ndërspitalore | Provat janë sintetike. Granti është i lidhur me misionin dhe revizionin dhe hiqet kur marrëdhënia mbaron. | P11–P13/P17, marrëveshje ndërspitalore dhe prova për pajisje reale, vjetërsi të sinjalit, gatishmëri, staf, transferim e rikuperim. [Ambulance](ambulance-management.md), [Emergency](emergency-coordination-traceability.md) |
| Cleaning, përdorimi real, oraret dhe migrimi i MVP-së | Pastrimi i databazës ka skemë të posaçme. Tabela historike mbetet nën kontratën e vet. | P10/P16/P17, migrim i autorizuar me rakordim, kontroll RLS dhe rollback. Procedura fizike dhe evidenca e checklistës kërkojnë prova. [Pajtueshmëria](cleaning-compatibility.md) |
| Transport, përjashtimet dhe rikuperimi pas pickup-it | Lëvizja, vendosja dhe rezervimi aktiv mbeten të lidhur deri në dizpozicion të autorizuar. | P14/P17, përgjegjësi e dokumentuar për mosdorëzim, devijim, pajisje alternative dhe rikuperim real. [Transport](internal-patient-transport.md) |
| Equipment, inspektime të pajisjes reale dhe kalibrim | Kushtet teknike dhe provat sintetike bllokojnë përdorimin e papërshtatshëm. | P14/P17, validim fizik, role operative dhe prova e shërbimit ose e mirëmbajtjes në pajisje përkatëse. [Equipment](equipment-and-maintenance.md) |
| Lab, përpunim i ndërprerë, rezultate të vonuara, delegim dhe LIS | Ruhet mostra, gjendja, versioni dhe përgjegjësia e pazgjidhur. Rregullat e pragut klinik kërkojnë autorizime. | P14/P17, protokoll i miratuar, prova e rakordimit të mostrës, verifikim i profesioneve dhe provë integrimi me LIS. [Laboratory](laboratory-coordination.md) |
| Radiology, ekzaminim i ndërprerë, raport i vonuar, delegim dhe RIS/PACS/DICOM | Raportet dhe provat e rezervimit ruhen. Identiteti i studimit mund të referohet, me procesin e kthimit të ndarë. | P14/P17, qeverisje e korrigjimit, validim fizik, qasje e autorizuar te imazheria dhe provë ndërveprimi. [Radiology](radiology-coordination.md) |
| Pharmacy, administrimi i barnave, e-prescribing, përdorimi pas kthimit dhe kufizimet reale | Preparimi, verifikimi, dorëzimi dhe rakordimi i stokut ruajnë evidencën. Kthimet në karantinë kërkojnë politikë të autorizuar. | P14/P17, aktorët klinikë, qeverisje farmaceutike, rakordim dhe prova e sistemeve të jashtme. [Pharmacy](pharmacy-coordination.md) |
| Nutrition, pajtimi klinik i alergjive, ushqimi fizik dhe dietat reale | Gjurmët dhe deklarimet janë sintetike. Kapaciteti dhe kujdestaria mbrohen pas përgatitjes. | P14/P17, miratim dietik, verifikim i të dhënave të alergjisë, prova fizike e ushqimit dhe procedura e incidentit. [Nutrition](nutrition-services.md) |
| Communication, urgjenca, dërgimi i jashtëm dhe endpoint-et reale | Inbox-i, politika, job-i dhe evidenca e transportit kanë kontrata të kufizuara. Afatet klinike nuk vendosen nga migrimi. | P15/P17, secret store, ofrues i miratuar, idempotencë e transportit, prova device/realtime, rakordim, fallback dhe mbikëqyrje njerëzore urgjente. [Communication](communication-notifications-audit.md) |
| Communication/Audit, offline, arkivim, retencion, fshirje dhe eksport | Rreshtat historikë dhe provat e domenit ruhen. Arkivimi i inbox-it mbron detyrimet. | P15–P18, qeverisje ligjore, kufij eksporti dhe testim i fshirjes së autorizuar me prova të ruajtura. [Communication](communication-notifications-audit.md) |
| P02.12, volum realist, disponueshmëri dhe rikuperim | Matjet dhe rikthimi janë në klasterë lokalë sintetikë. | P17/P18, ngarkesë aprovuar, procedurë backup/restore dhe hetim i performancës me buxhete të matshme. |

## Riprodhimi në mjedis të izoluar

Nga `backend`, `npm.cmd run test:db -- test/database/database-integration.db-spec.ts` ndërton klasterin e burimit në një direktori të përkohshme, konfigurimin stabil sintetik dhe migrimin 17→18. `POSTGRES_BIN` mund të tregojë te binarët PostgreSQL 18. Fixture-a krijon klasterin në loopback, cakton portën, provisionon principalët dhe verifikon destinacionin e migrate. Shembulli përdor HOSPITAL_ADMIN dhe CLEANER në dy spitale, sync për profilin dhe worker të lejuar shprehimisht. Katalogët e klinikës dhe politikat reale kërkojnë konfigurimet e miratuara të spitalit.

Prova e backup-it përdor `pg_dump --format=custom` me kredencialin e përkohshëm të pronarit të migrimit, host dhe portë loopback dhe emër të kontrolluar të databazës. Prova e rikthimit inicializon një klaster tjetër dhe provisionon rolet përpara `pg_restore --exit-on-error --single-transaction`. Ajo verifikon që destinacioni të jetë bosh. Rolet dhe objektet globale të klasterit kërkojnë provisionim veçmas nga një dump i një databaze. ACL-të e objekteve, RLS, FK-të, indekset, extension-et, funksionet, historiku i migrimeve dhe të dhënat e provës krahasohen pas rikthimit. Për forma të ndryshme të të njëjtit CHECK, PostgreSQL riparson të dyja përkufizimet në të njëjtën skemë të përkohshme të kthyer me rollback. `NOT NULL` kontrollohet në çdo kolonë. [PostgreSQL pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html), [PostgreSQL pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html).

Për të rigjeneruar manifestin e kontratave vendos `HOSPITALFLOW_WRITE_DB_MANIFEST=1` gjatë ekzekutimit të suite-s së integrimit. Manifesti ruan vetëm katalogun dhe kodet e lejeve. Testi i performancës përdor një fixture të dedikuar dhe `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Claim-i i matur kthehet me rollback. [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html).

## Regjistri i migrimeve

Vendosja inkrementale krahasoi historikun e ruajtur me skedarët në disk. Instalimi i pastër përdori të njëjtat migrime dhe Prisma Migrate mbeti regjistri i vendosjes.

| # | Migrimi | SHA-256 |
| ---: | --- | --- |
| 1 | `20261130110000_create_hospital_foundation` | `abbaa7da90db1db300f6ce137b07e6fe624c71ce036b8638913cb48910b0f897` |
| 2 | `20261130120000_create_identity_authorization` | `62f8fec69e3f83dbb06f7e5106267fa83a63b46c7af562ab5cc8e88157a90178` |
| 3 | `20261130130000_create_hospital_organization` | `d88930be48b785a601c4cc238d381f11a034a007de4f23eda7469b81b484f37e` |
| 4 | `20261130140000_create_patient_staff_foundation` | `3b2d09d7192fb4ffb4b24c0ece4a89831e9c13d10043814098c4545c991a95c6` |
| 5 | `20261130150000_create_shared_workflow` | `607ce3b0c48e98705bef65e9108e73599c823ad925d78a997289abf2732716d5` |
| 6 | `20261130160000_create_clinical_coordination` | `7f55c875e7182d6bfbfe7f99f8413d62b29edc0f2dd29f39e8c53fb4b79355b9` |
| 7 | `20261130170000_create_appointment_scheduling` | `8d2c85953122ee3e665284bab4fbcffcf6bc00ac3fe2fd892c09196043203e36` |
| 8 | `20261130180000_create_ambulance_foundation` | `963fd8f2c584b41a95bcdf9ab754f348be5680bd048d924bae596ae88630638f` |
| 9 | `20261201190000_create_emergency_coordination` | `093e6339cddc0082fa40fcd34d8f48db376e956f79b071ae5b1081a26f555843` |
| 10 | `20261202100000_create_cleaning_and_hygiene` | `cde42f9ffd58caa5f27984436c21d95c91ae4e6a1186740f0db9d466195fe75d` |
| 11 | `20261202110000_create_internal_patient_transport` | `4f3ba9f556c4b0c38776817453fa99b86cc16d961e4c7fff78c4dc06a57b4cb2` |
| 12 | `20261202120000_create_equipment_and_maintenance` | `d1610be25b1ffe94ce4b505f67e94cab4554c6529fcf1721c926a889bde8410b` |
| 13 | `20261202130000_create_laboratory_coordination` | `9c1490789eb5808b1e9fa3444763135a7c9ceaba5b110f138729b586fffb84c1` |
| 14 | `20261202140000_create_radiology_and_temporal_reservations` | `9bf75cd5ec5ce403bb0d77a1b78aabee0bf900bc9c48841847273c675977c54f` |
| 15 | `20261204110000_create_pharmacy_inventory` | `856046922fc9a497f6bf3589c2bb5ac12711fbe5350f4f90576c0b3a8600d777` |
| 16 | `20261204120000_create_nutrition_services` | `597ac5b7271e6c98b305c6cc556880ab227e9243f850984d034940e72ff26f64` |
| 17 | `20261204130000_create_communication_foundation` | `c0738df7a6edb2d56e6bf9362aff0b97dfc4069dda8022140a4b757a333e710e` |
| 18 | `20261204140000_integrate_database_foundation` | `48def32f428344d8452798f1ad3f183f0ad15877f62341d664c3eb91c7df7785` |

## Provat e validimit dhe veprimet korrigjuese

Mjedisi përdori PostgreSQL, `pg_dump` dhe `pg_restore` **18.0**, Node.js **24.22.1**, npm **11.19.1** dhe Prisma CLI/Client/Adapter PG **7.10.1**. Host-i raportoi Windows NT **10.0.26300.0** dhe **20** procesorë logjikë. PostgreSQL i provave përdori databaza dhe kredenciale sintetike, porta loopback dhe direktori të përkohshme.

| Komanda ose prova | Exit code | Evidenca |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | NestJS build. Prebuild gjeneroi Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Lint i backend-it dhe testeve. |
| `node_modules/.bin/tsc.cmd --noEmit` në `backend` dhe `mobile` | 0 / 0 | Kontrolli i tipeve në të dy projektet. |
| `node_modules/.bin/vitest.cmd run` | 0 | 20 teste unit. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts` | 0 | 5 teste E2E. |
| `node node_modules/prisma/build/index.js validate` | 0 | Skema Prisma valide. |
| `prisma migrate deploy` dhe `prisma migrate deploy --config <stage-communication>` | 0 | Instalimi i pastër, vendosja deri në P02.11 dhe kalimi inkremental. Riekzekutimi nuk gjeti migrime në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Përputhje e skemës së vendosur dhe e asaj të restauruar. |
| `Get-FileHash -Algorithm SHA256` dhe kontrolli `_prisma_migrations` | 0 | 17 checksum-et e mëparshme dhe skedari 18 përputhen. |
| `pg_dump --format=custom` dhe `pg_restore --exit-on-error --single-transaction` | 0 / 0 | Dy klasterë lokalë, riformimi i kontrolluar i principalëve, historia, provat e pacientit dhe runtime i kufizuar pas rikthimit. |
| `npm run prepare:runtime -- <temp>` dhe `npm ci --omit=dev --no-audit --no-fund` | 0 / 0 | Paketimi i prodhimit dhe verifikimi i Prisma Client pa CLI. |
| `node --import <loopback-only> dist/main.js` | 0 i harness-it | `NODE_ENV=production`. `/health` dhe `/health/ready` dhanë HTTP 200 me databazën e arritshme. Pas ndalimit të saj, `/health` qëndroi HTTP 200 dhe `/health/ready` dha HTTP 503. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0 | 0 gjetje. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0 --omit=dev` | 0 | 0 gjetje në varësitë e prodhimit. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Kontrolli i whitespace-it dhe degës `feature/hospitalflow-one-architecture`. Git dha njoftime LF/CRLF dhe ruajti punën lokale. |

### Dështimet e riprodhuara

- Prova fillestare me historikun 17-migrimësh ktheu një UUID të ri nga `register_patient` në transaksionin e vjetër pas revokimit. Migrimi i 18-të e lidh snapshot-in fiks me lock-un e rreshtave të grant-it. Regresioni vërteton refuzimin në `REPEATABLE READ` dhe në `SERIALIZABLE`, me zero rreshta të pacientit të refuzuar.
- Një provë e hershme pas korrigjimit kryente një autorizim me lock përpara ndryshimit të anëtarësisë dhe e priste revokimin në të njëjtën sekuencë. Lock-u e mbajti revokimin pezull. Prova për snapshot të vjetruar tani e merr snapshot-in para revokimit dhe e thërret mutacionin pas commit-it të revokimit.
- Eventi i ri i ofertës infermierore shtoi dy rreshta të pritshëm në një skenar me caktim dhe follow-up. Prova e rollback-ut krahason saktësisht rreshtat para dhe pas, duke ruajtur ofertën e komituar më herët.
- Rikthimi i parë dha paraqitje SQL të ndryshme për tetë CHECK të njëjta semantikisht dhe një shprehje tjetër për një NOT NULL implicit. Prova verifikoi të gjitha kolonat e rikthyera dhe riparsoi definicionet e ndryshuara. Çdo CHECK doli ekuivalent. U krahasuan gjithashtu të gjithë FK-të, indekset, politikat dhe ACL-të.
- Regresioni i parë i plotë dha 440 kalime, 2 dështime dhe 0 teste të anashkaluara. Dy dështimet ishin pritshmëritë strukturore RLS në Laboratory dhe Radiology, ku numri 18 ishte kthyer gabimisht në 17 gjatë përditësimit të inventarit të migrimeve. U rikthye pritshmëria origjinale 18 në të dyja, sipas katalogut. Equipment ruajti pritshmërinë 17. Sqarimi i referencës së papërdorur në kodin e verifikimit hoqi një lint warning.

### Skedarët e paketës

- Të krijuar `backend/prisma/migrations/20261204140000_integrate_database_foundation/migration.sql`, `backend/test/database/database-integration.db-spec.ts`, `backend/test/database/integration-catalog.ts`, `docs/architecture/database-integration.md`, `docs/architecture/backend-database-contracts.md` dhe `docs/architecture/database-operation-manifest.json`.
- Të përditësuar `AGENTS.md` §34, `docs/architecture/overview.md`, `backend/prisma/migrations/README.md` dhe `backend/test/database/postgres-fixture.ts`.
- Suite-at `ambulance`, `appointment`, `care`, `cleaning`, `communication`, `coordination`, `emergency`, `equipment`, `hospital`, `laboratory`, `nutrition`, `pharmacy`, `radiology`, `transport` dhe `workflow` përfshijnë migrimin shtesë në inventarin e verifikuar. `coordination`, `nutrition`, `emergency` dhe `pharmacy` përfshijnë gjithashtu provat e reja të domeneve.

### Matjet sintetike dhe rikthimi

Dataset-i i matjes përmbante 160 kërkesa me detyrë dhe caktim për secilin nga dy spitalet sintetike, 24 njoftime për spitalin e matur dhe 24 punë në radhë. Pas `ANALYZE` rezultati i një ekzekutimi me `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ishte:

| Operacioni | Principal / plan i dukshëm | Rreshta | Ekzekutim |
| --- | --- | ---: | ---: |
| Vlerësimi IAM | Runtime, `Result` | 1 | 0,189 ms |
| Kërkesa Workflow të hapura | Runtime, `Limit`, indeksi `service_requests_hospital_id_encounter_id_status_idx` | 25 | 17,950 ms |
| Inbox personal | Runtime, `Function Scan` | 24 | 32,450 ms |
| Handoff i pazgjidhur | Worker, `Function Scan` | 25 | 1,846 ms |
| Query e brendshme e handoff-it | Owner për EXPLAIN, `Limit`, indeksi `event_resolutions_hospital_id_event_id_key` | 25 | 0,189 ms |
| Claim i punëve | Worker, `Function Scan`, me rollback | 10 | 30,162 ms |

Për planet `Function Scan`, EXPLAIN-i i jashtëm paraqet kufirin e funksionit. Plani i query-t të brendshme të handoff-it u inspektua veçmas. Në dataset-in e provës, matjet nuk dhanë arsye për indeks të ri. Provat e konkurrencës mbulojnë semantikën e lock-eve, përplasjet, fencing dhe serializimin. Mostrat janë matje lokale dhe nuk përcaktojnë SLA ose kapacitet të prodhimit.

Në ekzekutimin përfundimtar të provës së rikthimit, arkivi ishte **3 635 481 byte**. `pg_dump` zgjati **480 ms** dhe `pg_restore` **3 008 ms**. Koha e krijimit të klasterëve trajtohet veçmas nga koha e këtyre komandave. Pranimi pas rikthimit përfshiu projeksionin e inbox-it nga runtime, handoff-in nga worker-i, mohimin e leximit direkt të pacientit nga worker-i, identitetin e ruajtur, metadata të migrimeve dhe dallimin bosh në Prisma. Një rikthim lokal me të dhëna sintetike jep provë të këtij skenari.


## Pranimi i P02.12 dhe i bazës P02

**Statusi P02.12 — PASS. Statusi i bazës së autorizuar PostgreSQL/Prisma P02 — PASS.** Provat e pranimit përdorën PostgreSQL 18 të izoluar dhe të dhëna sintetike. Instalimi i pastër, kalimi nga baza e populluar me 17 migrime, riekzekutimi, kontrolli i checksum-eve dhe krahasimi Prisma pas vendosjes dhe rikthimit kaluan. Kontratat klinike dhe operative të shtyra mbeten në regjistrin e mësipërm.

| Inventari | Para P02.12 | Pas P02.12 |
| --- | ---: | ---: |
| Migrime | 17 | 18 |
| Skema domeni | 17 | 17 |
| Tabela domeni | 243 | 243 |
| Role IAM | 23 | 23 |
| Leje IAM | 338 | 338 |
| Hartëzime rol–leje | 776 | 776 |
| Funksione të lejuara për worker-in | 8 | 9 |
| Kontrata eventesh të materializueshme | 8 | 12 |
| Kontrata vetëm për gjurmim | 3 | 3 |
| Teste unit | 20 | 20 |
| Teste E2E | 5 | 5 |
| Teste PostgreSQL | 429 | 442 |
| Teste automatike gjithsej | 454 | 467 |

Komanda për regresionin e plotë `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile <temp>` përfundoi me **exit code 0**. Nga 467 testet, **467 kaluan, 0 dështuan dhe 0 u anashkaluan**. P02.12 shtoi 13 raste PostgreSQL. Nëntë janë në suite-n e integrimit dhe nga një te Coordination, Emergency, Nutrition dhe Pharmacy. Unit zgjati 0,952 s dhe E2E 3,38 s.

Koha totale e regresionit PostgreSQL ishte **418,99 s**. Vitest raportoi **1 202,30 s** kohë të agreguar nën `tests` në 18 skedarët e ekzekutuar paralelisht, përfshirë punën e fixture-ve. Fixture-a qendrore e P02.12 mori **55,228 s**, përfshirë **2,035 s** për kalimin 17→18. Nëntë trupat e testeve të asaj suite të marra së bashku morën **61,781 s**, duke përfshirë përgatitjen dhe rikthimin e klasterit dytësor brenda testit backup/restore.

| Suite PostgreSQL | Kaluan | Suite PostgreSQL | Kaluan |
| --- | ---: | --- | ---: |
| Ambulance | 23 | Appointment | 23 |
| Care | 19 | Cleaning | 20 |
| Communication | 22 | Coordination | 19 |
| Database Integration | 9 | Emergency | 26 |
| Equipment | 19 | Hospital | 23 |
| Identity | 40 | Laboratory | 28 |
| Nutrition | 35 | Organization | 31 |
| Pharmacy | 32 | Radiology | 33 |
| Transport | 25 | Workflow | 15 |

Brenda fushës së P02.12 nuk mbeti dështim bllokues i vërejtur. P03 ka si parakusht miratimin dhe një mjedis të autorizuar për verifikimin e identitetit real, me ndarjen e principalëve të databazës dhe testet e kufirit NestJS/RLS. [Varësitë e P03](backend-database-contracts.md#varësitë-e-p03).


## Regjistri i migrimit P03.02.01

| Nr. | Identifikuesi | SHA-256 |
| --- | --- | --- |
| 19 | `20261204190000_integrate_identity_lifecycle` | `069f01d97d0fcbd8c1f3987c56331ca7a2f7a5aec258ff80a6460766783cfa83` |

Migrimi i IAM vjen pas bazës së P02 dhe ruan checksum-et e 18 skedarëve të regjistruar më sipër. Inventari i ekzekutueshëm gjenerohet nga skema me 19 migrime. [Kontratat e lifecycle-it dhe provat e P03.02.01](identity-synchronization.md#p030201--integriteti-i-lifecycle-it-dhe-eventet-e-qëndrueshme) · [Manifesti i katalogut](database-operation-manifest.json)


## Regjistri i migrimit P03.03.01

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 20 | `20261205090000_integrate_own_hospital_membership_context` | `567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e` |

Migrimi shton vetëm hyrjen e kufizuar `hospitalflow_iam.own_active_hospital_memberships(uuid)`. Katalogu me 20 migrime numëron 407 funksione runtime, 5 sync dhe 9 worker, si dhe 245 tabela të mbrojtura nga 261 politika RLS. Prova inkrementale krahason historikun dhe regjistrat e mbushur të IAM, Care dhe Workflow nga migrimi 19. [Manifesti i katalogut](database-operation-manifest.json) · [Kontrata dhe raporti P03.03.01](hospital-transaction-context.md)


## Regjistri i migrimit P03.05.01

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 21 | `20261205100000_integrate_patient_self_access_context` | `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d` |

Ndryshimi i katalogut nga migrimi 20 është një rutinë runtime shtesë. Numërimi është 408 funksione runtime, 5 sync dhe 9 worker. Skemat, tabelat, indekset, FK-të, politikat RLS, rolet, lejet dhe hartëzimet ekzistuese mbeten në katalog. Migrimi përdor të njëjtin owner të databazës dhe vendos `EXECUTE` vetëm te runtime për rutinën e re. Inventari gjenerohet nga PostgreSQL 18 i izoluar. [Manifesti](database-operation-manifest.json) · [Kontrata dhe provat P03.05.01](contextual-authorization-rls.md#raporti-i-verifikimit-p030501)

## Regjistri i migrimit P05.02.01

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 22 | `20261205110000_integrate_workflow_authorized_read_contracts` | `5409335e2ee2492b52dcaa4a21cc108785b9ef6c6c31c45bdf5c9061762bc20c` |

Migrimi ruan 17 skemat, 245 tabelat me RLS, 261 politikat, 23 rolet IAM, 338 lejet dhe 776 lidhjet rol–leje. Inventari i rutinave runtime rritet nga 408 në 411. Pesë rutinat e identity sync dhe nëntë rutinat e notification worker ruajnë të njëjtat grante. Diferenca e manifestit përmban vetëm tre rutinat e kufizuara Workflow. PostgreSQL i izoluar ruajti historikun e verifikimeve, varësive, eskalimeve, auditit dhe outbox-it gjatë kalimit nga 21 në 22. [Manifesti](database-operation-manifest.json) · [Provat e migrimit dhe regresionit](shared-workflow-backend-acceptance.md)

## Regjistri i migrimit P06.01

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 23 | `20261205120000_integrate_patient_self_service_contracts` | `04110791a11024f13fc5f4d0cb9f6e0ed37bdcba055341e9319e88a21023a9ed` |

Inventari me migrimin 23 ka 17 skema, 246 tabela me RLS, 262 politika, 633 çelësa të huaj, 23 role IAM, 338 leje dhe 776 hartëzime. Rutinat runtime rriten nga 411 në 416. Pesë rutinat e identity sync dhe nëntë rutinat e notification worker ruajnë grantet e tyre. Tabela `hospitalflow_workflow.patient_assistance_details` shton një marrëdhënie një-me-një me kërkesën Workflow dhe një politikë kufizuese. Të 261 politikat e mëparshme përputhen me manifestin e migrimit 22. [Manifesti i katalogut](database-operation-manifest.json)

Testi inkremental mbushi migrimin 22 me pacient të verifikuar, episod aktiv, vendndodhje, ekip dhe asistencë me çelës historik. Verifikimi me login-in runtime dha një rekord pacienti të dukshëm dhe zero rreshta të episodit, vendndodhjes dhe ekipit. Pas migrimit 23, regjistrat autoritativë dhe hash-i i çelësit idempotent përputheshin me snapshot-in e mëparshëm. U kontrolluan të 22 checksum-et historike dhe ripërsëritja raportoi zero migrime në pritje. [Provat PostgreSQL](../../backend/test/database/patient-management.db-spec.ts)

## Regjistri i migrimit P06.02

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 24 | `20261205130000_integrate_patient_contact_and_encounter_history` | `11f588889b030107ab21a86a45f27be80411fcce211b11f7cd7b745bd7fc648e` |

Shtesa në skemën Care përmban tabelën private `patient_contacts`, çelësin referencial spital–pacient, politikën RLS kufizuese dhe dy indekse për renditjen e episodeve dhe kërkimin e eventit të aktivizimit. Përveç indeksit primar të tabelës së re, indekset e reja janë `encounters_hospital_id_patient_id_opened_at_id_idx` dhe `care_events_hospital_id_entity_entity_id_created_at_idx`.

| Inventari | Migrimi 23 | Migrimi 24 |
| --- | ---: | ---: |
| Skema të domeneve | 17 | 17 |
| Tabela të domeneve me RLS | 246 | 247 |
| Politika RLS | 262 | 263 |
| Çelësa të huaj | 633 | 634 |
| Kufizime të tjera | 3 151 | 3 159 |
| Indekse | 846 | 849 |
| Role IAM | 23 | 23 |
| Leje | 338 | 340 |
| Hartëzime rol–leje | 776 | 778 |
| Rutina runtime | 416 | 420 |
| Rutina identity sync | 5 | 5 |
| Rutina notification worker | 9 | 9 |

Grantet dhe politikat e mëparshme përputhen me manifestin e migrimit 23. Ndryshimi IAM përmban vetëm `patient.contact.manage.self` dhe `encounter.history.read.self` në rolin `PATIENT`. Prova inkrementale ruajti pacientin, episodin, alokimin e shtratit, ekipin dhe historikun e asistencës nga baza e populluar me të dhëna sintetike. Vendosja e pastër dhe ajo inkrementale regjistruan të 24 migrimet e përfunduara. Të 23 SHA-256 paraprake u përputhën me snapshot-in dhe me historikun Prisma. Përsëritja raportoi zero migrime në pritje dhe `prisma migrate diff --exit-code` ktheu 0. [Provat PostgreSQL](../../backend/test/database/patient-management.db-spec.ts) · [Manifesti](database-operation-manifest.json)

## Regjistri i migrimit P07

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 25 | `20261205140000_integrate_nurse_management_contracts` | `2850149b2f7fe425e06963523e5d611f87a5c76b697c95303e755474dd7f6857` |

Migrimi shton pesë rutina runtime për kontekstin, departamentet, caktimet, përshkrimin e mbrojtur dhe projeksionin e rishikimit. Inventari PostgreSQL ka 17 skema, 247 tabela me RLS, 263 politika, 634 FK, 849 indekse, 23 role, 340 leje, 778 hartëzime, 425 funksione runtime, pesë sync dhe nëntë worker. Krahasimi i manifestit ruajti 434 kontratat paraprake të funksioneve të ekspozuara. Të 24 checksum-et historike përputhen me kopjen para ndryshimit. [Manifesti](database-operation-manifest.json) · [Kontratat P07](nurse-management-api.md)

## Regjistri i migrimit P08

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 26 | `20261206090000_integrate_doctor_management_contracts` | `8fb3733493db0b0879a9a305ce01d1e70f51ecbafddf988928d4f8ebd3fbaef7` |

Migrimi shton gjashtë projeksione, dy hyrje komandash dhe katër funksione private. Inventari runtime rritet nga 425 në 433. Katalogu ruan 17 skema, 247 tabela me RLS, 263 politika, 634 FK, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje, 778 hartëzime, pesë rutina sync dhe nëntë rutina worker. [Manifesti](database-operation-manifest.json) · [Kontratat P08](doctor-management-api.md)

Prova inkrementale e PostgreSQL 18 mbushi P07 me pacient të verifikuar, episod aktiv dhe caktime Care. Pas vendosjes së migrimit 26, historiku dhe të 25 checksum-et paraprake u përputhën. Vendosja nga zero dhe përsëritja në klasterin e artefaktit production përfunduan me kodin 0. `prisma migrate diff --exit-code` dha 0. [Provat PostgreSQL](../../backend/test/database/doctor-management.db-spec.ts)

## Regjistri i migrimit P09

Migrimi 27 `20261206094500_integrate_appointment_management_contracts` përdor SHA-256 `9d7bb4351ecf0ecf016ed4e371b72410eb441c05d9adc2b63b5d6058a380545d`. Vjen pas 26 migrimeve të verifikuara. Prova e përditësimit mbjell një rezervim në P08, aplikon migrimin e ri, krahason rekordet dhe checksum-et dhe përsërit `migrate deploy`. [Migrimi SQL](../../backend/prisma/migrations/20261206094500_integrate_appointment_management_contracts/migration.sql) · [Provat](../../backend/test/database/appointment-management.db-spec.ts)

Inventari runtime rritet nga 433 në 439 rutina. Katalogu ka 17 skema, 247 tabela me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje, 778 hartëzime, pesë rutina sync dhe nëntë rutina worker. Gjashtë rutinat e reja përdorin `SECURITY DEFINER`, `search_path` të fiksuar dhe grant të dedikuar runtime. [Manifesti i operacioneve](database-operation-manifest.json) · [Kontratat P09](appointment-management-api.md)

## Regjistri i migrimit P10

Migrimi 28 `20261206103000_integrate_cleaning_management_contracts` përdor SHA-256 `f8b3625df660f0b2b15981bd2add7a5e99fbfcf9f20a44e5605c6abc1cadeab4`. Prova nga P09 mbolli një kërkesë dhe caktim Hygiene përpara përditësimit, verifikoi ruajtjen e tyre dhe krahasoi 27 checksum-et pararendëse me bajtet e skedarëve. [Migrimi SQL](../../backend/prisma/migrations/20261206103000_integrate_cleaning_management_contracts/migration.sql) · [Prova e vendosjes](../../backend/test/database/cleaning-management.db-spec.ts)

Inventari i katalogut kalon nga 439 në 451 funksione runtime. Ruhen 17 skema, 247 tabela me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje, 778 hartëzime, 5 funksione sync dhe 9 worker. Hyrjet P10 përdorin `SECURITY DEFINER` me `search_path` të fiksuar. Kontrolli i katalogut konfirmoi izolimin e grantit nga PUBLIC, anon, authenticated, sync dhe worker. [Manifesti dhe grantet](database-operation-manifest.json) · [API-ja P10](cleaning-management-api.md)

## Regjistri i migrimit P11.01

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 29 | `20261206111500_integrate_ambulance_fleet_crew_mission_contracts` | `f511b692413089a23ea7f90937a8390f4a81765a89cec675eba7406a15fe8f68` |

Migrimi P11.01 shton 18 hyrje për `hospitalflow_runtime` dhe katër funksione private. Katalogu përmban 469 rutina runtime, 5 rutina identity sync dhe 9 worker. Inventari i verifikuar ka 17 skema, 247 tabela të mbrojtura me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje dhe 778 hartëzime. Prova inkrementale e nisur nga P10 i populluar krahason 28 checksum-et historike dhe të dhënat sintetike të lidhura. [Migrimi SQL](../../backend/prisma/migrations/20261206111500_integrate_ambulance_fleet_crew_mission_contracts/migration.sql) · [Testet](../../backend/test/database/ambulance-management.db-spec.ts) · [Manifesti](database-operation-manifest.json)

## Regjistri i migrimit P11.02

| Nr. | Migrimi | SHA-256 |
| ---: | --- | --- |
| 30 | `20261206120000_integrate_ambulance_transport_handover_contracts` | `a1eeb740b36c4e4d289991ef69ec804ed01cd12f6e45da24bb5245f8e2dc2be4` |

Migrimi shton 12 hyrje runtime dhe katër funksione private. Inventari kalon nga 469 në 481 rutina runtime, me 5 rutina identity sync dhe 9 notification worker. Mbeten 17 skema, 247 tabela me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role dhe 340 leje me 778 hartëzime. Prova e izoluar verifikon kufizimet e rolit runtime në migrimin 29 dhe përditësimin mbi P11.01 të populluar. [Migrimi SQL](../../backend/prisma/migrations/20261206120000_integrate_ambulance_transport_handover_contracts/migration.sql) · [Provat](../../backend/test/database/ambulance-transport.db-spec.ts) · [Manifesti](database-operation-manifest.json)


## Regjistri i migrimit P12

| Nr. | Migrimi | SHA-256 |
| --- | --- | --- |
| 31 | `20261206130000_integrate_emergency_dispatch_contracts` | `b101be3a04f8a1f6d966b78995ae1e33b02237dedbda8737a631c1aee5022cff` |

Në bazën e saktë P11, dy testet me principalin runtime riprodhuan mohimin `42501` në tabelat e rasteve, vendndodhjeve, misioneve, granteve, auditit dhe GPS-së. Kontratat e leximit të kësaj baze kishin kufij numri, pa çelësa vazhdimi. Mungonin hyrjet e kufizuara për anulimin e misionit të lidhur dhe revokimin vetëm nga dërguesi. Këto boshllëqe preknin EM-DISP-06, EM-DISP-11, EM-DISP-13, EM-DISP-15 dhe EM-DISP-18. Migrimi përdor fjali SQL të fiksuara përmes kontratave ekzistuese dhe shton vetëm hyrjet e nevojshme. [Prova kundër P11](../../backend/test/database/emergency-dispatch-baseline.db-spec.ts)

Migrimi ruan 17 skema, 247 tabela me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje dhe 778 lidhje rol–leje. Shton 11 hyrje vetëm me `EXECUTE` për runtime dhe dy funksione private. Inventari kalon në 492 rutina runtime. Mbeten 5 rutina identity sync dhe 9 rutina worker. Migrimi përdor tabelat ekzistuese dhe nuk kërkon ndryshime në skemën Prisma. [Migrimi SQL](../../backend/prisma/migrations/20261206130000_integrate_emergency_dispatch_contracts/migration.sql) · [Manifesti](database-operation-manifest.json)


## Regjistri i migrimit P13.01

| Nr. | Migrimi | SHA-256 |
| --- | --- | --- |
| 32 | `20261206140000_integrate_emergency_team_resource_readiness_contracts` | `a8abb58077bf9fd4d016308ac1a38d7af49476969d3a7366dd98220cd9906402` |

Prova mbi P12 riprodhoi mohimin e leximit të tabelave të brendshme, mungesën e çelësave të vazhdimit për projeksionet pritëse dhe rezervimin e një dhome të zënë nga kontrata e atëhershme native. Migrimi shton projeksione të kufizuara, kontroll të okupimit për rezervimin, zëvendësim atomik dhe hyrje të kufizuara për lirimin dhe konfirmimin e mesazhit. [Testi i bazës P12](../../backend/test/database/emergency-team-baseline.db-spec.ts) · [Migrimi SQL](../../backend/prisma/migrations/20261206140000_integrate_emergency_team_resource_readiness_contracts/migration.sql)

Inventari ka 503 rutina runtime, 5 identity sync dhe 9 notification worker. Ruhen 17 skema, 247 tabela me RLS, 263 politika, 634 çelësa të huaj, 3 159 kufizime të tjera, 849 indekse, 23 role, 340 leje dhe 778 lidhje rol–leje. Skema Prisma ruan modelet ekzistuese. [Manifesti i databazës](database-operation-manifest.json) · [Kontrata P13.01](emergency-team-resource-readiness-api.md)


## Regjistri i migrimit P13.02

| Nr. | Migrimi | SHA-256 |
| --- | --- | --- |
| 33 | `20261206150000_integrate_emergency_handover_responsibility_transfer_contracts` | `24d2a0d4c0edc785bebcbb10b1944700d5bccaca5a9acf363cba848cdca85de6` |

Prova e P13.01 me principalin runtime riprodhoi `42501` mbi rreshtat e përbashkët të dorëzimit, evidencës, revizioneve, rishikimeve dhe transferimit. `prehospital_projection` jepte vetëm përmbledhjen e autorizuar me katër fusha. Migrimi shton projeksione të kufizuara për radhën, evidencën dhe historikun. Ai përdor `SECURITY DEFINER` me `search_path = pg_catalog, pg_temp` dhe `EXECUTE` vetëm për `hospitalflow_runtime`. [Provat e kontratave që mungonin](../../backend/test/database/emergency-handover-baseline.db-spec.ts) · [SQL i migrimit](../../backend/prisma/migrations/20261206150000_integrate_emergency_handover_responsibility_transfer_contracts/migration.sql)

Katalogu kalon në 507 funksione runtime dhe ruan 5 identity sync dhe 9 notification worker. Të 17 skemat, 247 tabelat me RLS, 263 politikat, 634 çelësat e huaj, 3 159 kufizimet e tjera, 849 indekset, 23 rolet, 340 lejet dhe 778 hartëzimet ruajnë inventarin ekzistues. Modelet Prisma mbeten sipas skemës së mëparshme. [Manifesti](database-operation-manifest.json)


## Regjistri i migrimit P14.01

`20261206160000_integrate_internal_patient_transport_contracts` shton tetë funksione `SECURITY DEFINER` me `EXECUTE` për `hospitalflow_runtime` dhe katër funksione ndihmëse pa leje për principalët e aplikacionit. Rutinat runtime përdorin `search_path=pg_catalog, pg_temp`, projeksione të kufizuara dhe kontrollin aktual të spitalit dhe aktorit. SHA-256 `3f8c34ef022d0ca43fedac94604e9b6a613b42e819a05a23738860cf62e70236`. Inventari ka 34 migrime, 17 skema të domenit, 247 tabela të mbrojtura me RLS, 263 politika, 634 foreign keys, 3 159 kufizime të tjera dhe 849 indekse. Katalogu përfshin 23 role, 340 leje, 778 lidhje rol–leje, 515 funksione runtime, 5 identity-sync dhe 9 notification-worker. [Kontratat P14.01](internal-patient-transport-api.md) · [Manifesti PostgreSQL](database-operation-manifest.json)


## Regjistri i migrimit P14.01.01

`20261206170000_integrate_exclusive_transport_destination_reservations` shton `destination_reservations` dhe `destination_room_fences` me RLS dhe pa qasje direkte për principalët e aplikacionit. Katër FK të reja ruajnë lidhjen me planin, stafin dhe dhomën. Dy hyrjet runtime janë `reserve_destination` dhe `read_destination_reservation`. Pas korrigjimit katalogu numëron 249 tabela, 265 politika, 638 foreign keys, 3 174 kufizime të tjera, 856 indekse dhe 517 funksione runtime. SHA-256 `8b6bf3b7812a15559413190c45da96cf157a5d1544dccba9be2bf83f1bf04306`. [Manifesti PostgreSQL](database-operation-manifest.json) · [Kontrata e rezervimit](internal-patient-transport-api.md#p140101--rezervimi-ekskluziv-i-shtratit)


## Regjistri i migrimit INT-01

`20261206180000_integrate_shared_hospital_and_cleaning_context_contracts` shton dy hyrje runtime të kufizuara për emrin dhe zonën e spitalit, dhe për departamentet e mbikëqyrësit aktiv. Kontrolli i `set_priority` ruan autorizimin e Workflow kur përsëritet e njëjta komandë. SHA-256 `5a01345db97ed40e00c81c127316a7404a4f2e2057d8dcee4a80bd669954317f`. [Manifesti PostgreSQL](database-operation-manifest.json) · [Evidenca INT-01](shared-contract-integration-int-01.md)


## Regjistri i migrimit P14.02

`20261207100000_integrate_equipment_maintenance_management_contracts` është migrimi 37. Shton shtatë projeksione të pajisjeve dhe mirëmbajtjes për principalin runtime, dhe verifikon caktimin aktual të teknikut gjatë inspektimit të një sloti të planifikuar. Tabelat, RLS dhe kufizimet e rezervimit ruajnë të njëjtët identifikues e rregulla. SHA-256 `323dda28e4d9c16a816f1cb5148c25c8867d4067cc8679684015800cba004e57`. [Provat dhe dorëzimi](equipment-maintenance-management-api.md)


## Regjistri i migrimit P14.03

Migrimi 38 `20261207130000_integrate_laboratory_management_contracts` shton rutinat Laboratory me leje `EXECUTE` për runtime. Krahasimi i katalogut 37 → 38 ruan skemat, relacionet, kufizimet, politikat dhe indekset. SHA-256 `e4cc90ca1799d5c0cdcb212fead5921a58e3310ec50d5c148d0a33b6b16369d0`. [Evidenca e integrimit](laboratory-management-api.md)


## Regjistri i migrimit P14.04

Migrimi `20261207200000_integrate_radiology_management_contracts` shton dhjetë projeksione të kufizuara për Radiology dhe një funksion privat për kufirin e faqes. Kontrolli i ndryshimit në PostgreSQL 18 përfshin instalimin e bazës me 39 migrime, aplikimin vetëm të migrimit 40, riaplikimin dhe Prisma diff. Inventari i marrëdhënieve, privilegjeve të vjetra, indekseve dhe RLS mbetet i njëjtë. SHA-256 `8276faa35ffd7958b1e7ab1ea067cec0f05a167aa133e2d44658a01e1fd8a202`. [Evidenca P14.04](radiology-management-api.md)
