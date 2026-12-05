# HospitalFlow One QA01

QA01 ushtron kufirin HTTP të backend-it të kompiluar nga checkpoint-i P07 `974448236df38211f291b32618c1d18f4d2878e2`. Paketa përdor një databazë PostgreSQL 18 të përkohshme dhe një ofrues autentikimi HTTPS sintetik. Asnjë test nuk kërkon llogari Supabase, konfigurim klinik ose URL databaze të dhënë nga përdoruesi.

## Nisja

Përdor një checkout të pavarur të `feature/hospitalflow-one-independent-qa` me Node.js 24.22.1, Git, OpenSSL dhe binarët PostgreSQL 18. Përdor një llogari të zakonshme sistemi për `initdb`. Në Linux, nëse `pg_ctl` nuk është në PATH, cakto `POSTGRES_BIN` te direktoria e binarëve, për shembull `/usr/lib/postgresql/18/bin`. Në Windows, harness-i kontrollon vendndodhjet standarde të PostgreSQL 18 dhe Git for Windows. `QA01_OPENSSL_BIN` mund të tregojë drejtpërdrejt te ekzekutuesi OpenSSL.

Nga rrënja e checkout-it:

```text
npm --prefix qa/independent ci
npm --prefix qa/independent run verify
npm --prefix qa/independent test
npm --prefix qa/independent test -- --case=E-03
```

`verify` kontrollon degën, prejardhjen, kufirin e ndryshimeve, mjetet, 25 SHA-256 dhe skemat për 76 operacionet. `test` kopjon kodin P07 në një direktori të përkohshme, instalon backend-in nga lockfile, kompilon aplikacionin, aplikon migrimet dhe nis shërbimet e testit në `127.0.0.1`. Kodi i checkout-it për backend dhe mobile mbetet i pandryshuar. Çdo varësi është e fiksuar me lockfile. Për instalim nga një cache ekzistues, cakto `QA01_NPM_CACHE` dhe `QA01_OFFLINE=1`.

Kur platforma krijon degën e sesionit, `QA01_SESSION_BRANCH` duhet të përmbajë emrin e saktë. Verifikimi i prejardhjes nga P07 dhe kufiri `qa/independent/` mbeten në fuqi. Në Windows, komandat Git të harness-it i japin besim vetëm direktorisë së këtij checkout-i, në procesin e komandës, për të mbuluar ndryshimin e pronarit midis sandbox-it dhe procesit PostgreSQL.

## Rezultatet

Ekzekutimi shkruan `results/local-run.json`. Raporti regjistron kodet e komandave, skenarët, numëruesin e operacioneve, statuset HTTP, validimin e skemës dhe përputhjen e korrelacionit. Identifikuesit e kërkesave, tokenët, cursor-ët dhe trupat e përgjigjeve nuk ruhen si dëshmi. Kodet e daljes janë `0` për kalim, `1` për pohime të dështuara dhe `2` për bllokues të mjedisit ose nisjes.

- [Fixture-at sintetike](FIXTURES.md)
- [Mbulimi](COVERAGE.md)
- [Regjistri i defekteve](DEFECTS.md)
- [Raporti i ekzekutimit QA01](QA01.md)
