# Matrica e mbulimit QA01

| Fusha | Skenarët | Pohimi i pavarur |
|---|---|---|
| A — Kontrata HTTP | A-route, A-01 deri A-04 | Inventari i rrugëve publike dhe të mbrojtura, skemat, header-at, UUID-të, DTO-të strikte, media type, no-store dhe korrelacioni |
| B — Autentikimi dhe autorizimi | B-01 deri B-05 | Kredenciale sintetike jo të vlefshme, paraqitje e autorizuar, anëtar pa leje, spital tjetër, UUID e huaj, identitet i dyfishtë dhe revokimi aktual |
| C — Workflow | C-01 deri C-04 | Pronësia e ofertës, refuzimi me replay, pranimi, lifecycle, varësi detyruese, verifikues me leje dhe ndarje e detyrave, eskalim i zgjidhur dhe mbyllje e parakohshme |
| D — Pacientët | D-01 deri D-04 | Vetëprofili i verifikuar, historiku, fushat e mbrojtura, versioni i kontaktit, alokimi i shtratit dhe privatësia e progresit |
| E — Infermieria | E-01 deri E-04 | Kohorta Care, departamenti, inbox-i, përshkrimi, ricaktimi, rishikimi, sqarimi, përgjigjja efektive dhe detyrimet e pazgjidhura |
| F — Konkurrenca dhe qëndrueshmëria | F-01 deri F-06 | Konvergjenca idempotente, konflikt semantik dhe versioni, cursor i ndryshuar ose i futur në scope tjetër, gjenerim i kufizuar me fara të fiksuara |

Prova individuale A-route për një operacion të mbrojtur verifikon refuzimin te kufiri HTTP dhe skemën e përgjigjes. Mbulimi pozitiv raportohet veçmas, kur një kërkesë merr përgjigje 2xx të validuar. Mbulimi i një operacioni nuk nënkupton mbulimin e çdo statusi, filtri ose tranzicioni të tij.

E-04 është jashtë kontratës HTTP të P07. Shkrimi i përgjigjes nga mjeku përgatit E-03 me principalin runtime dhe rutinën SQL të publikuar. F-06 mbetet jashtë ekzekutimit QA01. Rastet e revokimit QA01 matin qasjen pas commit-it të ndryshimit. Provat me të dhëna klinike, provider real ose lidhje prodhimi janë jashtë këtij validimi.

[Evidenca sipas operacionit dhe statusit](results/qa01.json)


## Operacionet me përgjigje të validuara vetëm në prova negative

- `GET /api/v1/hospitals/encounters/{encounterId}/care-team`
- `GET /api/v1/hospitals/encounters/{encounterId}/locations`
- `GET /api/v1/hospitals/patients`
- `GET /api/v1/hospitals/patients/{patientId}`
- `GET /api/v1/hospitals/patients/{patientId}/encounters`
- `GET /api/v1/hospitals/patients/me/encounters/{encounterId}/care-team`
- `GET /api/v1/hospitals/patients/me/requests/{requestId}`
- `GET /api/v1/hospitals/workflow/requests/{requestId}/tasks`
- `GET /api/v1/hospitals/workflow/tasks`
- `GET /api/v1/hospitals/workflow/tasks/{taskId}/assignments`
- `GET /api/v1/hospitals/workflow/tasks/{taskId}/escalations`
- `GET /api/v1/hospitals/workflow/tasks/{taskId}/verifications`
- `GET /api/v1/hospitals/workflow/verifications/{verificationId}`
- `GET /api/v1/hospitals/workflow/verifications/pending`
- `POST /api/v1/hospitals/encounters/{encounterId}/activate`
- `POST /api/v1/hospitals/encounters/{encounterId}/cancel`
- `POST /api/v1/hospitals/encounters/{encounterId}/complete`
- `POST /api/v1/hospitals/encounters/{encounterId}/transfer`
- `POST /api/v1/hospitals/patients`
- `POST /api/v1/hospitals/patients/{patientId}/encounters`
- `POST /api/v1/hospitals/workflow/requests/{requestId}/cancel`
- `POST /api/v1/hospitals/workflow/tasks/{taskId}/cancel`
- `POST /api/v1/hospitals/workflow/tasks/{taskId}/verification/reject`
