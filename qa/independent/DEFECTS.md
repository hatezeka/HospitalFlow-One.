# Regjistri i defekteve dhe vëzhgimeve QA01

**Defekte të konfirmuara në aplikacion** 0 në skenarët e ekzekutuar.

## QA01-OBS-01 — Përgjigjja për një listë infermierore pa episode të dukshme

| Fusha | Evidenca |
|---|---|
| Operacioni | `GET /api/v1/hospitals/nursing/patients/{patientId}/encounters` |
| Parakushti | Infermier sintetik me lejet e listimit, në spitalin e testit. Pacienti i zgjedhur nuk ka marrëdhënie aktive Care me infermierin, ose marrëdhënia sapo është mbyllur. |
| Riprodhimi | `npm --prefix qa/independent test -- --case=E-01` për një pacient pa caktim. `--case=B-05` mat edhe kalimin nga një marrëdhënie aktive te mohimi pas mbylljes. |
| Pohimi | Asnjë episod jashtë marrëdhënies aktuale dhe asnjë ndryshim i dukshëm kundrejt një identifikuesi që mungon. |
| Vëzhgimi | Për të dy identifikuesit, `200` me zero rreshta dhe të njëjtën faqe bosh, përfshirë `nextCursor: null`. OpenAPI gjithashtu deklaron `404 RESOURCE_NOT_FOUND` për kontekstin e padisponueshëm. |
| Ndikimi | Paqartësi e dokumentimit për klientët që trajtojnë listën bosh dhe 404. Provat e izoluara nuk zbuluan episode ose dallim mes këtyre dy identifikuesve. |
| Klasifikimi | Vëzhgim dokumentimi me ndikim të ulët. |
| Drejtimi i mundshëm | Përshkruaj shprehimisht rastin e listës bosh dhe kushtet e 404 në kontratën e operacionit. |

Raporti i ekzekutimit ruan metodën, shtegun e dokumentuar, statusin, numrin e rreshtave, kodin e gabimit dhe rezultatet e skemës. [Evidenca e redaktuar](results/qa01.json)
