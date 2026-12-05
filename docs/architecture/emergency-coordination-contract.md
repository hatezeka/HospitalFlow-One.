# Kontrata Ambulance Management → P02.09

P02.08 ruan përgjegjësinë e misionit, destinacionin e zgjedhur, pozicionin, vlerësimin e mbërritjes dhe dorëzimin e dërguar. Emergency Dispatch Connect do të zotërojë rastin dhe alokimin. Emergency Team Connect do të zotërojë gatishmërinë e ekipit pritës dhe provën e pranimit. Kjo faqe përshkruan ndërfaqet e ardhshme. [Databaza dhe verifikimi i P02.08](ambulance-management.md).

## Kufiri transaksional dhe vetitë e ngjarjes

Përdor `workflow_events.id` dhe `outbox.event_id` si identifikues të sinjalit. Envelope përmban spitalin operues, `event_type` dhe `schema_version=1`. Payload-i i P02.08 ka vetëm `missionId` dhe `resourceId`. Projeksionet klinike dhe koordinatat kërkohen nga një shërbim që kontrollon kontekstin në momentin e leximit. Identifikuesi i një spitali destinacioni shërben si referencë dhe duhet vërtetuar nga autorizimi ndërspitalor i P02.09 para ndarjes së të dhënave.

Për dërgime të përsëritura konsumatori ruan `event_id` dhe rezultatin e tij. Për mutacionet, çelësi i riprovimit lidhet me aktorin, spitalin, operacionin dhe argumentet. Gjendja e vjetër, ndryshimi i destinacionit ose autorizimi i munguar refuzojnë mutacionin. Kur një veprim kërkon ndryshim të përbashkët në të njëjtën databazë, vendimi, FK-të, versioni, auditi dhe outbox-i kryhen në të njëjtin transaksion. Mbi kufirin e shërbimeve, outbox-i mban rezultatet e veprimeve të kryera dhe konsumatori mban përpunimin idempotent. Dërgimi fizik i njoftimit dhe konfirmimi njerëzor kanë prova të veçanta.

## Emergency Dispatch Connect

| Rrjedha | Burimi → kontrata dhe ngjarja | Autorizimi dhe të dhënat | Transaksioni dhe dështimi |
| --- | --- | --- | --- |
| Regjistrimi i rastit | Burim i verifikuar → regjistër rasti P02.09. Ngjarja e rastit pret implementim. | Dispeçer i autorizuar në spitalin operues. Fillimisht ID, burim dhe kohë. | Regjistri dhe idempotenca e burimit kryhen së bashku. Rast i dyfishtë kthen rezultatin e kontrolluar. |
| Verifikimi i vendngjarjes | `scene_locations`, `ambulance.scene.recorded` → dëshmi e versionuar për rastin. | Dispeçeri i rastit dhe ekuipazhi i caktuar. Koordinata vetëm për kontekst aktiv. | `record_scene` ruan burimin dhe versionin në të njëjtën njësi pune. Versioni i vjetër refuzohet. |
| Klasifikimi | Rasti i ardhshëm → vendim të atribuuar të dispeçerisë. | Leje specifike dhe burim njerëzor i autorizuar. Kodi dhe evidenca e vendimit. | Kriteret dhe taksonomia kërkojnë specifikim. Vendimi i paregjistruar mbetet i panjohur. |
| Burimet e ambulancës | `vehicles`, `vehicle_status`, `vehicle_capabilities` → katalog operacional. Audit `ambulance.vehicle.availability`. | Dispeçer në spital. Gjendje, ID automjeti, aftësi të konfiguruara. | Leximi është snapshot. `assign_mission` verifikon gatishmërinë dhe rezervon brenda transaksionit. |
| Caktimi | `assign_mission`, `mission_assignments` → lidhje rast–mision. `ambulance.mission.assigned`. | Dispeçer i autorizuar, turn i gatshëm në të njëjtin spital. Eventi përmban ID. | Referenca e rastit dhe rezervimi duhen lidhur atomikisht kur ndajnë databazën. Konfliktet e caktimit refuzohen. |
| Pranimi dhe refuzimi | `missions` dhe `advance_mission` → pasqyra e rastit. `ambulance.mission.accepted` ose `ambulance.mission.declined`. | Udhëheqësi i caktuar shkruan. Dispeçeri i rastit lexon përfundimin. | Version dhe çelës riprovimi mbrojnë misionin. Pala marrëse përpunon çdo ID eventi vetëm një herë. |
| Ricaktimi | `reassign_mission` dhe caktimet historike → zgjedhje tjetër. `ambulance.mission.assigned`. | Dispeçeri krijues, pa pranim ose me refuzim. | Rezervimi i ri dhe lirimi i vjetër janë atomikë. Dështimi ruan caktimin origjinal. |
| Mbështetja | `support_requests` → radhë e dispeçerisë. `ambulance.support.requested` ose `ambulance.support.withdrawn`. | Ekuipazhi i misionit kërkon. Dispeçeri me kontekst koordinon llojin e kërkuar. | Dokumenti dhe outbox-i krijohen bashkë. Alokimi, përgjigjja dhe mbyllja e mbështetjes presin P02.09. |
| Spitali pritës | `destinations` → referencë e kontrolluar e marrësit. `ambulance.destination.selected`. | Udhëheqës i caktuar dhe autorizim i posaçëm nga marrësi. Publikohet vetëm ID. | Çdo ndryshim versionon destinacionin. Mesazhet e destinacionit të vjetër mbeten histori dhe veprimet mbi të refuzohen. |
| Mbyllja e rastit | `NO_TRANSPORT`, handover dhe mbështetja → përfundim rasti. `ambulance.mission.no_transport` ekziston. | Dispeçeri i rastit dhe dëshmia e autorizuar e përgjegjësisë së zgjidhur. | Rregulli i rastit kontrollon misionet dhe mbështetjen. Misioni me pacient pret provën pritëse. |

## Emergency Team Connect

| Rrjedha | Burimi → kontrata dhe ngjarja | Autorizimi dhe të dhënat | Transaksioni dhe dështimi |
| --- | --- | --- | --- |
| Pre-alert | `prearrival_reports` → radhë pritëse. `ambulance.transport.pre_arrival`. | Marrësi i autorizuar për versionin aktual të destinacionit. ID dhe kontekst minimal. | Përpunim idempotent. Destinacion i zëvendësuar refuzohet për veprim aktual. |
| GPS dhe ETA | `read_position`, `read_transport` → situatë pritëse. `ambulance.transport.eta_updated`. | Autorizim ndërspitalor për atë mision. Vetëm pozicioni i nevojshëm dhe freskia. | Leximi verifikon kohën dhe destinacionin. Mostra e vjetruar nuk pasohet nga status mbërritjeje. |
| Deklarimi i afërsisë | `prearrival_reports.NEARBY` → sinjal. `ambulance.transport.nearby`. | Udhëheqësi deklaron. Marrësi duhet të jetë i autorizuar. | Një sinjal për lloj dhe destinacion. Sinjali ruan kohën dhe mbetet i ndarë nga mbërritja. |
| Raporti paraspitalor | `prehospital_encounters`, `care_records`, `handovers` → pamje klinike e minimizuar. | Staf klinik me kontekst të verifikuar te dorëzimi. Qasja te të dhënat kërkon politikë të miratuar. | Raporti duhet të lidhet me versionin e saktë të dorëzimit. Konteksti i paprovuar mban raportin të mbyllur. |
| Stafi dhe ekipi emergjent | IAM dhe Care → disponueshmëri, caktim dhe gatishmëri të ekipit pritës. Ngjarjet presin P02.09. | Anëtarësi dhe staf aktiv në spitalin pritës, role sipas detyrës. | Përgjegjësia dhe gatishmëria shënohen në operacione të veçanta. Konfliktet refuzohen pa ndryshuar caktimin e mëparshëm. |
| Ambienti dhe pajisjet | Org dhe workflow → përgatitja e dhomës dhe e pajisjeve. Ngjarjet presin P02.09. | Rol dhe kontekst i ekipit të pritjes. ID dhome dhe status, pa përmbajtje klinike në njoftim. | Caktimi verifikon disponueshmërinë. Përgatitja ruhet me evidencën e vet të autorizuar. |
| Ndihma e specialistit | Care dhe motori i detyrave → kërkesë e kufizuar për konsultë pritëse. | Kontekst klinik i verifikuar dhe autorizim për pacientin. | Mbështetja ruan kërkesën dhe përgjigjen. Roli i përgjithshëm nuk zëvendëson kontekstin. |
| Mbërritja | `missions.AT_HOSPITAL` → evidencë e deklaruar. `ambulance.mission.at_hospital`. | Ekuipazhi konfirmon destinacionin. Pritësi regjistron konfirmimin e vet sipas politikës së ardhshme. | Ruhet versioni i destinacionit. Mbërritja hap shqyrtimin e kontrolluar. |
| Shqyrtimi dhe sqarimi | `handovers` → shqyrtim nga spitali pritës. `ambulance.handover.submitted`. | Staf i caktuar pritës me lejet klinike dhe lidhjen e autorizuar me episodin. | Versioni i raportit dhe sqarimet duhen ruajtur. Para provës së pranimit gjendja është `HANDOVER_PENDING`. |
| Pranimi dhe transferimi | Dorëzimi, identiteti i marrësit dhe provat pritëse → vendim i atribuuar P02.09. | Aktor aktiv i spitalit pritës, caktim klinik, kontekst i autorizuar ndërspitalor. | Pranimi duhet të jetë unik për versionin efektiv. Mbyllja e përgjegjësisë dhe auditi kryhen në një transaksion të kontrolluar. |

## Evidenca minimale për transferim

P02.09 duhet të lidhë provën e pranimit me `handover_id`, misionin, episodin paraspitalor dhe versionin aktual të destinacionit. Prova duhet të ruajë ID-në e spitalit të dërguesit dhe pritësit, identitetin e marrë nga stafi pritës i verifikuar, kontekstin e caktimit klinik, kohën e serverit, versionin e raportit, vendimin dhe çelësin idempotent. Kjo provë mund të autorizojë tranzicionin e ardhshëm të përgjegjësisë vetëm për dorëzimin e caktuar. Dublikata, konteksti i vjetruar dhe prova për spital tjetër refuzohen. Përfundimi i misionit dhe rikthimi në gatishmëri vazhdojnë të kenë kushte të veçanta.
