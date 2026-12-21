# API_CONTRACT_MAPPING — SMART

"API" në këtë projekt = funksionet RPC të Supabase (`supabase.rpc(...)`) + leximet me RLS + Realtime. Nuk ka OpenAPI sepse aplikacioni nuk përdor REST-in e NestJS. Klienti i tipizuar = funksionet `api.ts` në çdo `features/*` me tipe TypeScript.

| Kërkesa SMART | Kontrata ekzistuese | E re (propozim) |
|---|---|---|
| Doctor Dashboard | eskalimet (lexim RLS), `detyrat_e_mia_te_derguara`, `raportet_e_hospitalizimit`, `terminet_e_pacientit`, `disponueshmeria_ime`, `profili_im` | `mjeku_kreu()` (një lexim i agreguar) |
| Patient Workspace | `kartela_e_pacientit`, `historiku_i_pacientit`, `raportet_e_hospitalizimit`, `terapite_e_hospitalizimit`, `kerkesat_e_hospitalizimit` | zgjerim i `kartela_e_pacientit` |
| Raporti | `ruaj_raportin`, `konfirmo_raportin`, `ndaj_raportin_me_pacientin` | fushat e reja + `shabllonet_e_raportit` |
| Terapia | `urdhero_terapine`, `nderpre_terapine`, `ndaj_terapine_me_pacientin` | (katalogu pas G2) |
| Doctor–Nurse | `krijo_detyren`, `prano_detyren`, `mbyll_detyren`, `ricakto_detyren`, `dergo_mesazh`, `konfirmo_mesazhin` | `fillo_detyren` |
| Lokacioni | `dergo_ftesen`, `anulo_ftesen`, `ftesat_e_derguara`, `ftesat_e_mia`, `hap_ftesen`, `konfirmo_ftesen` | ftesa te stafi me afat |
| Rounds | `pacientet_e_shtruar`, `kontrollet_e_perseritura`, `gjenero_kontrollet` | `vizitat_e_dites()`, `fillo_viziten`, `perfundo_viziten` |
| Availability | `vendos_disponueshmerine`, `mjeket_e_disponueshem`, `stafi_me_repartet` | statuset e reja |
| Nurse queue | `prano_kerkesen`, `fillo_kerkesen`, `perfundo_kerkesen`, `eskalo_te_mjeku`, `infermieri_konfirmon`, `radha_e_detyrave` | `radha_ime()` |
| QR | `dhoma_nga_qr`, `skano_vendin` | shtrati/byzylyku me të njëjtin model |
| Observations | `regjistro_shenjat`, `shkruaj_shenimin` | `korrigjo_shenjat` |
| Handover | `draft_i_dorezimit`, `konfirmo_dorezimin`, `prano_dorezimin`, `dorezimet_e_hapura` | zgjerim i draftit |
| Pastrimi | `kerko_pastrimin`, `merr_pastrimin`, `fillo_pastrimin`, `perfundo_pastrimin`, `inspekto_dhomen` | njoftim "dhoma gati" |
| Transport | `kerko_shoqerim`, `vendos_shoqerimin`, `shenjo_arritjen`, `shoqerimi_i_pacientit` | fushat e transportit |
| Push | `pajisjet_push`, `njoftimet_push`, `merr_njoftimet_per_dergim`, `raporto_dergimin_push`, Edge `dergo-njoftimet` | statusi "i lexuar" |
| Live | Realtime: `service_requests`, `task_escalations`, `appointments`, `detyrat_e_kujdesit`, `mesazhet_e_kujdesit`, `shenjat_vitale`, `shenimet_infermierore`, `ftesat_e_lokacionit`, `kerkesat_pastrimit`, `hospitalizimet` | tabelat e reja të shtohen në publikim |
