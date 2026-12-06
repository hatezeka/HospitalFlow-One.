# Contract source

| Item | Value |
|---|---|
| Contract used | P07 checkpoint `974448236df38211f291b32618c1d18f4d2878e2` (`feature/hospitalflow-one-architecture`) |
| OpenAPI | `docs/architecture/openapi.json`, SHA-256 `ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4`, 76 operations, 66 paths |
| Mobile snapshot | unchanged since P16.03; `npm run contracts:check` and `npm run api:check` exit 0 |
| P11 (218 ops / 190 paths / 340 codes / 30 migrations / 1,217 tests) | **not published** on any remote branch at the read-only check (architecture still `9744482`; `independent-qa` same OpenAPI hash; `master`, `rbac-laptop` carry none). No sync was performed. |
| Hospital display name / IANA time zone | not in P07 → kept as "unavailable"; times shown in device time and labelled so |

Backend files were only read; nothing was merged, copied or modified outside
`mobile/`.
