# SMART_DOCTOR_ARCHITECTURE

## Navigimi (ruhet ai ekzistues, i përshtatur)
Sot: Kreu · Orari · Pacientët · Pasqyra · Aktiviteti · Profili (6 skeda).
Propozim, më afër specifikimit dhe pa humbur asgjë: **Kreu · Pacientët · Detyrat · Orari · Profili**. "Pasqyra" dhe "Aktiviteti" futen te Kreu (numrat) dhe Profili (aktiviteti). "Komunikimi" nuk bëhet skedë më vete, sepse mesazhet janë në kontekstin e pacientit (kartela); skeda Detyrat bashkon detyrat e dërguara dhe konsultimet.

## Kreu (SMART-02)
```
mjeku_kreu() ──► { profili: emri, specializimi, reparti, disponueshmeria,
                   eskalimet: [PENDING_REVIEW urgjente → normale → ACCEPTED],
                   detyrat_per_rishikim, raportet_draft, terminet_sot, njoftimet }
```
Renditja sipas rëndësisë (rregull deterministik në SQL): urgjente → me vonesë → në pritje → të tjera. Live: `task_escalations`, `detyrat_e_kujdesit`, `appointments`.

Veprimet e shpejta: Raport i ri (zgjidh pacientin e ekipit) · Skano (QR) · Kontakto infermieren (mesazh te kartela) · Regjistro vizitën (pas SMART-06) · Konsultimet · Ndaj vendin (ftesa).

## Workspace i pacientit
`KartelaEPacientit` mbetet e vetmja faqe: koka (episodi, dhoma, shtrati, reparti, infermierja përgjegjëse) → veprimet e shpejta → seksione me prioritet (detyrat aktive, kërkesat, shenjat e fundit, raportet, terapitë, mesazhet). Laboratori dhe dokumentet nuk shfaqen derisa të ketë burim.

## Dokumentimi (SMART-04)
Raporti: arsyeja · anamneza · ekzaminimi · vlerësimi · diagnoza (tekst i mjekut) · plani · udhëzimet · kontrolli i ardhshëm. Template sipas specializimit (vetëm struktura, pa përmbajtje klinike të gatshme). DRAFT → Konfirmo (autori, koha, versioni) → PDF. Zëri pas G1.

## Ward rounds (SMART-06)
`vizitat_e_dites()` → lista me rendin dhe statusin → Fillo → dokumento / detyrë / kontroll → Përfundo; drafti ruhet në server.
