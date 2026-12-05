# Engineering Package 01.1 — Siguria e varësive

Verifikuar më 30 nëntor 2026 në `feature/hospitalflow-one-architecture` me Node.js 24.22.1 dhe npm 11.19.1. Auditimet mbulojnë varësitë npm të backend-it sipas regjistrit të përdorur atë ditë.

## Gjendja para dhe pas

| Inventari | Para | Pas |
| --- | --- | --- |
| `npm audit --json` | 10 paketa, 2 low, 3 moderate, 5 high, dalje 1 | 0, dalje 0 |
| `npm audit --omit=dev --json` me manifestin e zhvillimit | 3 paketa high, dalje 1 | 0, dalje 0 |
| `npm audit --omit=dev` në instalimin e dedikuar të runtime-it | Pa instalim të dedikuar | 0, dalje 0 |

npm numëron edhe paketat prind. Tre gjetjet high të prodhimit vinin nga i njëjti njoftim për `effect`, përmes `@prisma/config` dhe `prisma`. Lista e njoftimeve më poshtë deduplikohet sipas identifikuesit GHSA.

## Rrugët, ekspozimi dhe korrigjimet

| Rruga para korrigjimit | Versionet para → pas dhe vendimi | Ekspozimi dhe prova |
| --- | --- | --- |
| `@prisma/client → prisma → @prisma/config → effect`. `prisma` është edhe varësi direkte zhvillimi. `@prisma/config` dhe `effect` janë transitivë. | Prisma CLI, Client, Adapter PG dhe config mbetën në 7.10.1. `effect` 3.20.0 → 3.22.5 me override vetëm te `@prisma/config@7.10.1`. Versioni i parë i korrigjuar është 3.22.1. Prisma config e fikson 3.20.0. Override-i ruan major-in 3 dhe u provua me generate, validate dhe migrate deploy në PostgreSQL të izoluar. | Përdoret në build dhe migrime. U verifikua se npm e instalon edhe me `--omit=dev --omit=peer` përmes optional peer. Nuk u gjet import nga kodi i runtime-it. Instalimi i dedikuar e përjashton fizikisht këtë zinxhir. |
| `@nestjs/cli → minimatch`. CLI është varësi direkte zhvillimi dhe minimatch është transitiv. | CLI 12.0.11 → 12.0.12. minimatch 10.2.6 → 11.0.5 përmes patch-it të CLI. Versioni i parë i korrigjuar i minimatch është 11.0.1. CLI 12.0.12 kërkon Node ≥20.11. | Ndikon në komandat e build-it dhe rrugët që përpunojnë glob-e. Build-i i izoluar dhe ai i workspace kaluan. Të dy paketat u përjashtuan nga runtime-i. |
| `@nestjs/mau → inquirer → external-editor → tmp`. MAU është varësi direkte zhvillimi. Tri paketat pasuese janë transitive. | MAU mbeti 0.2.9. Override-i inquirer 8.2.6 → 8.2.7 ruan serinë 8 dhe kalon te `@inquirer/external-editor@1.0.3`. `external-editor@3.1.0` dhe `tmp@0.0.33` u hoqën nga zinxhiri. Patch-et për tmp janë 0.2.4 dhe 0.2.6 sipas njoftimit. Zëvendësimi shmang imponimin e tmp 0.2.x mbi kërkesën ^0.0.33. | Përpunimi i inputit dhe skedarëve të përkohshëm ndodh në mjetin e deploy-it. `mau --help` kaloi. Deploy-i me një llogari të jashtme nuk u ekzekutua. |
| `@nestjs/mau → undici`. undici është transitiv zhvillimi. | Override-i undici 6.20.1 → 6.29.1 ruan serinë 6, mbulon të gjitha intervalet e gjetura dhe kërkon Node ≥18.17. | MAU përdor klient HTTP në ekzekutimet e deploy-it. Runtime-i i aplikacionit nuk instalon paketën undici të MAU. Auditimi i npm nuk verifikon kopjen e undici të integruar në Node.js. |

Tri override-et prekin vetëm zinxhirët e treguar. Rishikojini kur Prisma ose MAU deklarojnë vetë versione të korrigjuara. Mbajini build-in dhe migrimet në mjedise të ndara nga shërbimi HTTP, me kredenciale të kufizuara për detyrën përkatëse. Gjetjet që prekin mjetet e zhvillimit duhen trajtuar edhe kur këto mjete mungojnë në runtime.

## Instalimi i prodhimit

Ekzekuto nga `backend/` në mjedisin e build-it. Përdor një shteg të ri jashtë `backend/`, me prind ekzistues.

~~~powershell
npm ci --include=dev
npm run build
npm run prepare:runtime -- <shtegu-i-ri>
~~~

Skripti krijon manifest dhe lockfile vetëm për runtime-in me zgjidhje offline nga lockfile-i i projektit. Verifikon versionin dhe integritetin për çdo paketë të mbetur dhe refuzon praninë e mjeteve të njohura të build-it. Artifakti përmban edhe `dist/` me klientin Prisma të gjeneruar. Vendos në mjedisin e shërbimit vetëm artifaktin e përgatitur dhe përdor konfigurimin e prodhimit nga procesi.

~~~powershell
npm ci --omit=dev
npm audit --omit=dev
npm run start:prod
~~~

Një instalim me manifestin e plotë të projektit përfshiu fizikisht 265 paketa edhe me `--omit=dev --omit=peer`. Manifesti i gjeneruar instaloi 131 paketa. Verifikova praninë e Prisma Client, Adapter PG dhe pg dhe mungesën e Prisma CLI, Prisma config, effect, Nest CLI, MAU, Vitest dhe TypeScript. Migrimet ekzekutohen në mjedis të dedikuar me instalimin e plotë dhe me një lidhje të autorizuar për migrime. Kontrolli i paketës përdori vetëm një databazë PostgreSQL të përkohshme në loopback.

## Regjistri i verifikimit

| Komanda | Rezultati | Dalja |
| --- | --- | --- |
| `npm ls --all --json`, `npm explain <paketat e prekura>` | Pema dhe rrugët e inspektuara | 0 |
| `npm run build` | Passed | 0 |
| `npm run test` | Passed, 20/20 | 0 |
| `npm run test:e2e` | Passed, 5/5 | 0 |
| `npm run lint` dhe `oxlint --type-aware scripts/` | Passed | 0 |
| `npx.cmd tsc --noEmit` nga `mobile/` | Passed | 0 |
| `npm run prisma:validate`, `npm run prisma:generate` | Passed | 0 |
| `npm ci --include=dev`, `npm run build` në mjedisin e izoluar | Passed | 0 |
| `npm run prepare:runtime -- <shtegu>`, `npm ci --omit=dev` në artifakt | Passed | 0 |
| `npm exec -- prisma migrate deploy` në PostgreSQL 18 të izoluar | Passed, zero migrime SQL në historik | 0 |
| `node smoke.mjs` nga instalimi i dedikuar | Passed, nisi `dist/main.js`, health dhe readiness HTTP 200, auth i simuluar HTTP 200/401, commit dhe rollback | 0 |
| `mau --help` | Passed | 0 |
| `git diff --check`, `git status` | Passed | 0 |

Auditimet e kontrolluara raportojnë zero gjetje të mbetura. Në mjedisin e provës, Node.js 24.22.1 raporton undici të integruar 7.30.1, versioni i korrigjuar i serisë 7 për GHSA-2m5v-pch6-74hx. Ky kontroll u krye veçmas nga auditimi npm i varësive. [Njoftimi i Node.js](https://nodejs.org/en/blog/release/v24.22.1/) · [Njoftimi i undici](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx)

Verifikimi i HTTP përdori një ofrues të simuluar dhe PostgreSQL 18 të izoluar. Nisja në shërbimin e prodhimit, autentikimi kundrejt Supabase ekzistuese dhe deploy-i përmes MAU mbeten të paverifikuara. Para publikimit, përsërit auditimet mbi lockfile-in dhe artifaktin e ndërtimit dhe verifiko versionin e Node.js në mjedisin e vendosjes.

## Njoftimet unike nga auditimi fillestar

| Paketa | Njoftimi | Rëndësia | Intervali nga npm | Versioni i zgjedhur ose heqja |
| --- | --- | --- | --- | --- |
| effect | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw) | high | `<=3.22.0` | 3.22.5 |
| minimatch | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | moderate | `>=7.0.0 <11.0.1` | 11.0.5 |
| tmp | [GHSA-52f5-9888-hmc6](https://github.com/advisories/GHSA-52f5-9888-hmc6) | low | `<=0.2.3` | Hiqet me inquirer 8.2.7 |
| tmp | [GHSA-ph9p-34f9-6g65](https://github.com/advisories/GHSA-ph9p-34f9-6g65) | high | `<0.2.6` | Hiqet me inquirer 8.2.7 |
| undici | [GHSA-c76h-2ccp-4975](https://github.com/advisories/GHSA-c76h-2ccp-4975) | moderate | `>=6.0.0 <6.21.1` | 6.29.1 |
| undici | [GHSA-g9mf-h72j-4rw9](https://github.com/advisories/GHSA-g9mf-h72j-4rw9) | moderate | `<6.23.0` | 6.29.1 |
| undici | [GHSA-cxrh-j4jr-qwg3](https://github.com/advisories/GHSA-cxrh-j4jr-qwg3) | low | `>=6.0.0 <6.21.2` | 6.29.1 |
| undici | [GHSA-f269-vfmq-vjvj](https://github.com/advisories/GHSA-f269-vfmq-vjvj) | high | `>=6.0.0 <6.24.0` | 6.29.1 |
| undici | [GHSA-2mjp-6q6p-2qxm](https://github.com/advisories/GHSA-2mjp-6q6p-2qxm) | moderate | `<6.24.0` | 6.29.1 |
| undici | [GHSA-vrm6-8vpv-qv8q](https://github.com/advisories/GHSA-vrm6-8vpv-qv8q) | high | `<6.24.0` | 6.29.1 |
| undici | [GHSA-v9p9-hfj2-hcw8](https://github.com/advisories/GHSA-v9p9-hfj2-hcw8) | high | `<6.24.0` | 6.29.1 |
| undici | [GHSA-4992-7rv2-5pvq](https://github.com/advisories/GHSA-4992-7rv2-5pvq) | moderate | `<6.24.0` | 6.29.1 |
| undici | [GHSA-p88m-4jfj-68fv](https://github.com/advisories/GHSA-p88m-4jfj-68fv) | moderate | `<6.27.0` | 6.29.1 |
| undici | [GHSA-g8m3-5g58-fq7m](https://github.com/advisories/GHSA-g8m3-5g58-fq7m) | low | `<6.27.0` | 6.29.1 |
| undici | [GHSA-8xcm-r25x-g524](https://github.com/advisories/GHSA-8xcm-r25x-g524) | moderate | `<6.28.0` | 6.29.1 |
| undici | [GHSA-m8rv-5g2x-5cg5](https://github.com/advisories/GHSA-m8rv-5g2x-5cg5) | moderate | `<6.28.0` | 6.29.1 |
| undici | [GHSA-v3r7-h72x-cjcm](https://github.com/advisories/GHSA-v3r7-h72x-cjcm) | moderate | `<6.28.0` | 6.29.1 |
| undici | [GHSA-35p6-xmwp-9g52](https://github.com/advisories/GHSA-35p6-xmwp-9g52) | low | `<6.27.0` | 6.29.1 |
| undici | [GHSA-r53p-7pc4-xj5r](https://github.com/advisories/GHSA-r53p-7pc4-xj5r) | low | `<6.28.1` | 6.29.1 |
| undici | [GHSA-rfgv-xxqx-mfg5](https://github.com/advisories/GHSA-rfgv-xxqx-mfg5) | high | `>=6.7.0 <6.28.1` | 6.29.1 |
| undici | [GHSA-4qv8-2p9j-2685](https://github.com/advisories/GHSA-4qv8-2p9j-2685) | moderate | `>=6.5.0 <6.29.1` | 6.29.1 |
| undici | [GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx) | high | `>=4.0.0 <6.29.1` | 6.29.1 |
| undici | [GHSA-qrxm-fqhp-jwvm](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm) | high | `>=4.2.1 <6.29.1` | 6.29.1 |
| undici | [GHSA-9fm3-97px-rjf6](https://github.com/advisories/GHSA-9fm3-97px-rjf6) | moderate | `>=5.15.0 <6.29.1` | 6.29.1 |
| undici | [GHSA-vxpw-j846-p89q](https://github.com/advisories/GHSA-vxpw-j846-p89q) | high | `<6.27.0` | 6.29.1 |

Gjithsej 25 njoftime unike.
