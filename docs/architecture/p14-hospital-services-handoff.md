# P14 — Dorëzimi i shërbimeve spitalore

| Domeni | Rrugë / operacione OpenAPI | Përgjegjësia vendase | Kontrata |
| --- | ---: | --- | --- |
| Internal Patient Transport | 26 / 29 | Plani, kujdestaria dhe transporti i përkohshëm ose i përhershëm. Care ruan identitetin dhe vendosjen. | [P14.01 / P14.01.01](internal-patient-transport-api.md) |
| Equipment and Maintenance | 33 / 39 | Regjistri kanonik, rezervimi, kufizimet, mirëmbajtja dhe verifikimi i rikthimit. | [P14.02](equipment-maintenance-management-api.md) |
| Laboratory | 32 / 37 | Mostra, përpunimi, rezultati i versionuar, publikimi dhe konfirmimi i zbatueshëm. | [P14.03 / P14.03.02](laboratory-management-api.md) |
| Radiology | 31 / 38 | Ekzaminimi, pajisja, ndërprerja dhe raporti efektiv. Kthimi Transport mund të përfundojë para publikimit. | [P14.04](radiology-management-api.md) |
| Pharmacy | 39 / 45 | FEFO, sasitë ekzakte, ledger-i, përgatitja, verifikimi, lëshimi, pranimi dhe kthimi. | [P14.05](pharmacy-management-api.md) |
| Nutrition | 40 / 45 | Dieta e autorizuar, evidenca e sensibilitetit, menuja, porcionet, përgatitja, dorëzimi dhe pranimi. | [P14.06](nutrition-management-api.md) |

P14 i konsoliduar kaloi validimin lokal inxhinierik me 1,367 teste, pa dështime ose anashkalime. Inventari i konsoliduar ka 517 operacione në 448 rrugë, përfshirë 233 operacione në gjashtë prefikset P14. Resurset fizike, qeverisja klinike, standardet institucionale të përjashtimeve dhe sistemet e jashtme kërkojnë validimin dhe autorizimin përkatës. Vendosja Care dhe rezervimet kanonike duhet të përdoren nga integrimet pasuese. Gjurmët e njoftimit, kujdestarisë, konfirmimit klinik, administrimit dhe konsumit kanë kontrata të veçanta.

## Dorëzimi teknik P15 Notifications and Realtime

| Prodhuesi | Ngjarja ose përgjegjësia | Gjendja në Communication |
| --- | --- | --- |
| Shared Workflow | Krijimi i kërkesës dhe i caktimit. Burimi i lidhjes së marrësit me kërkesën ose detyrën. | `service_requests.created` dhe `task_assignments.created` kanë strategji ekzistuese. |
| Internal Transport | Lifecycle i udhëtimit, ndryshimi i planit dhe evidenca e dorëzimit. | Harta e marrësve për ngjarjet native Transport kërkon miratim të dedikuar. |
| Equipment | Kufizimi, mirëmbajtja, rezervimi dhe rikthimi operacional. | Kufizimi operativ vendoset nga Equipment. Strategjitë e njoftimit për pjesëmarrësit e prekur kërkojnë autoritet të përcaktuar. |
| Laboratory | Publikimi i rezultatit ekzakt dhe njoftimi me rëndësi të shprehur. | `laboratory.result.released` dhe `laboratory.result.important_notice` përdorin strategjinë LAB_RELEASE. |
| Radiology | Publikimi i raportit ekzakt dhe njoftimi i shprehur. | `radiology.report.released` dhe `radiology.report.important_notice` përdorin RADIOLOGY_RELEASE. |
| Pharmacy | Rezervimi, lëshimi, pranimi, kthimi dhe kufizimi i lotit. | `pharmacy.inventory.batch_restricted` është kontratë audit-only. Politika për marrës realë kërkon miratim. |
| Nutrition | Ndryshimi dietik/kontekstual dhe gjurma operative e përgatitjes, lëshimit, dorëzimit dhe pranimit. | `nutrition.request.context_changed` përdor CARE_TEAM. Evidenca dietike mbetet në domen. |
| Emergency | Komunikimi i regjistruar me dërguesin dhe spitalin pritës. | `emergency.communication.recorded` ka strategji ekzistuese. `available` dhe `incoming.offered` mbeten audit-only. |

P15 duhet të verifikojë kontratën v1 të outbox-it, publikimin me përsëritje të sigurt dhe deduplikimin sipas ngjarjes, identitetin e worker-it, leasat dhe autoritetin e marrësit në çastin e materializimit dhe të leximit. Realtime duhet të kufizohet sipas spitalit dhe marrësit, me rimarrje pas shkëputjes dhe trajtim të revokimit. Payload-i duhet të mbajë identifikuesit minimalë të kontratës. Teksti klinik mbetet nën leximin e autorizuar të domenit. Zbatimi, kanalet e jashtme dhe strategjitë e reja presin autorizimin P15. [Baza e Communication](communication-notifications-audit.md)

## Manifesti i checkpoint-it, eksportit dhe kopjes rezervë

Lista e propozuar lidh shtegun dhe SHA-256 për çdo skedar të përzgjedhur. Checkpoint-i lokal nis nga `ea0aa30c6617146b0147b90ad844130cd399ea6e` në degën `feature/hospitalflow-one-architecture`. Pas autorizimit, kontrollohen dega, HEAD, gjendja e staging dhe gjurmët e skedarëve. Vetëm shtigjet e manifestit futen në staging dhe lista e staged krahasohet me manifestin. Commit-i lokal dhe publikimi në degën e autorizuar përdorin miratimet përkatëse. Git bundle i checkpoint-it propozohet për kopje rezervë lokale. Pas krijimit, kopja verifikohet me `git bundle verify` dhe rikthim në një shteg të veçantë testimi. Kontratat eksportohen me shtigje relative sipas listës së veçantë dhe kontrollohen kundrejt SHA-256. Dy skedarët mobile listohen vetëm për ruajtje të punës lokale, jashtë Git checkpoint-it dhe eksportit të kontratave. Kredencialet, `.env`, varësitë, artefaktet lokale të testit dhe të dhënat e databazave përjashtohen.

[Manifesti selektiv i propozuar](p14-publication-backup-manifest.json)
