# Matrica e pranimit P16.10

| Kërkesa | Statusi | Evidenca ose kufiri |
| --- | --- | --- |
| Checkpoint frontend/backend dhe izolimi i degëve | PASS | HEAD/tree, digest blob OpenAPI, remote refs dhe Git fsck |
| A — konfigurimi dhe ndarja e mjediseve | PASS | Validuesi, profilet dhe gate synthetic. TLS real i P17 mbetet veçmas. |
| B — klienti i tipizuar, afati, anulimi dhe redirect | PASS | Jest loopback HTTP dhe regresioni i API-së |
| C — token, login, restore, logout dhe konteksti | PARTIAL | Frontend dhe auth sintetik. Smoke i NestJS mbetet i bllokuar. |
| D — lejet dhe izolimi | PARTIAL | Frontend nuk dërgon kërkesa pa kontekst. RLS aktual nuk u provua. |
| E — transport dhe rakordim SSE | PARTIAL | Stream HTTP real me fixture W70/W71. NestJS SSE mbetet i bllokuar. |
| F — inventari dhe moduli | PASS | 542 rreshta, hapësirat kanonike, adapteri i përbashkët dhe provat sintetike |
| G — gabime dhe qëndrueshmëri | PASS | Semantika e mutacioneve, ngrirja, redirect, gabime të lokalizuara dhe regresioni D-10 |
| Rrjedhat dhe autoritetet ndërmjet domeneve | PASS | Regresioni i P16.09 dhe modulet ekzistuese |
| NestJS me identitete sintetike | BLOCKED | Nuk u identifikua mjedis i izoluar i miratuar |
| PostgreSQL 18 dhe RLS | BLOCKED | Instanca ekzistuese dëgjon në wildcard dhe izolimi i saj nuk u provua |
| Native fizik, APK/IPA, VoiceOver, TalkBack, push | NOT TESTED | Eksportet dhe Chrome japin nivele të ndryshme kualifikimi |
| Siguria e varësive dhe eksportet | PASS | Dy auditime, skanimi i bundle dhe kontrollet e eksportit |
| Prodhimi | NOT TESTED | Pranimi në sistem dhe kualifikimi institucional kërkojnë prova të veçanta |

[Komandat dhe rezultatet](TEST_EVIDENCE.md) · [Dorëzimi P17](P17_HANDOFF.md)
