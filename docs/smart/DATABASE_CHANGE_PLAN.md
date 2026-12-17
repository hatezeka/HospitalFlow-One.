# DATABASE_CHANGE_PLAN — SMART

Rregulla: migrime idempotente në `supabase/migrations/`, testuar dy herë në Postgres lokal (port jo 5432), teste T47+ me raste pozitive dhe negative; aplikim në prove vetëm me miratim; asnjë prekje e `kerkesat_pastrimit` pa arsye; pa projektin e ekipit `fwyhswsastpisixfxvbi`.

| Migrimi (propozim) | Faza | Ndryshimi | Ripërdor |
|---|---|---|---|
| `m24_kreu_smart` | SMART-02 | RPC lexuese `mjeku_kreu()`, `infermierja_kreu()`, `radha_ime()`; `disponueshmeria`: + `NE_VIZITE`, `NE_KONSULTIM`; `kartela_e_pacientit`: + infermierja përgjegjëse, + historia e kërkesave | `service_requests`, `task_escalations`, `detyrat_e_kujdesit`, `raportet_mjekesore`, `appointments`, `ekipi_i_kujdesit` |
| `m25_komunikimi` | SMART-03 | `detyrat_e_kujdesit.statusi`: + `NE_PROGRES` (+ `filluar_me`); RPC `fillo_detyren`; trigger njoftimi te mjeku kur mbyllet; RPC `kerko_ndihme_nga_kolegu`; njoftim kur dhoma bëhet e gatshme | `njoftimet_push`, `detyrat_historia` |
| `m26_dokumentimi` | SMART-04 | `raportet_mjekesore`: + `arsyeja`, `vleresimi`, `udhezimet`, `kontrolli_i_ardhshem`; tabelë `shabllonet_e_raportit` (sipas specializimit, të redaktueshme nga mjeku) | `konfirmo_raportin`, korrigjimi ekzistues |
| `m27_koordinimi` | SMART-06 | `vizitat_e_repartit` (episodi, mjeku, rendi, statusi, drafti); `shenjat_vitale.korrigjon_id`; `listat_e_kontrollit` + `versionet` + `hapat` + `plotesimet`; zgjerim i shoqërimit për transportin; `ftesat_e_lokacionit` për stafin me afat | `kontrollet_e_perseritura`, `ftesat_e_lokacionit` |
| *(pas G2)* `katalogu_diagnozave`, `katalogu_barnave` | SMART-04 | Tabela vetëm-lexim, të ngarkuara nga burim i licencuar | — |
| *(pas G3)* `evidencat_klinike` + bucket privat | SMART-05 | Si `evidencat_e_pastrimit`, por me episodin dhe bazën e pëlqimit | modeli i M20 |
| *(pas G4)* `turnet` | — | Orari i turneve | — |
| *(pas G5)* `alarmet` | SMART-06 | Kategoritë, konfirmimi, përshkallëzimi | — |
