# Raporti inxhinierik P16.09-A

## Detyra dhe analiza

P16.09-A shton Komunikimin, Njoftimet dhe Realtime në frontend. Dega e autorizuar është `feature/hospitalflow-one-frontend-cloud`. Commit-i i verifikuar në disk dhe në GitHub është `9d8dccee6c69a2798c467fdd641f3a8c77c3ddca`, tree `d232a19e8c3547333b36b92df11d446dae9b3658`, prindi `a957fb785a4ec31cadb0fb94ed71afa40665c6a0`. Kontratat vijnë nga P15 `9e1367c354eef3c311c0309e201d75d068f2e3c6`. Dega kishte punë lokale në nisje. Ajo u verifikua dhe u vijua nga i njëjti checkpoint.

## Implementimi dhe skedarët

- `src/features/communication/` mbulon inbox-in, historikun, numrin e palexuar, detajin, leximin, konfirmimin e njoftimit, arkivimin dhe gjurmën. Preferencat përdorin versionin e serverit. Endpoint-et shfaqin regjistrimin, gjendjen dhe revokimin.
- `src/app/(app)/communication/` shton `/communication`, `/communication/notifications/[recipientId]` dhe `/communication/threads/[threadId]`. Hyrjet kontekstuale shfaqen te njoftimi dhe te kërkesat e autorizuara të mjekut dhe infermierit. Biseda mbulon historikun, dërgimin, konfirmimin e marrjes dhe ndryshimet e pjesëmarrjes.
- Transporti SSE i veçantë nga JSON përdor bearer-in, spitalin dhe cursor-in opak. Koordinatori i përbashkët rakordon inbox-in, numrin e palexuar dhe detajin aktiv përpara ruajtjes së cursor-it. Ndryshimi i kontekstit anulon punën në vazhdim. Auditi i deleguar dhe metrika agregate përdorin lejet e deklaruara nga kontrata.
- Hyrjet e njoftimeve dhe preferencat përdorin navigimin, sesionin dhe klientin e përbashkët. Gjurmët e konfirmimit klinik dhe të transferimit të përgjegjësisë mbeten të pavarura nga veprimet e Communication. D-10 ruan payload-in dhe çelësin origjinal kur rezultati i një shkrimi mbetet i panjohur.

[Inventari i plotë me 25 operacione](OPERATION_INVENTORY.json) · [Ekranet dhe pronësia](SCREEN_OPERATION_MAPPING.md) · [Regjistri i implementimit](IMPLEMENTATION_LEDGER.md)

## Testimi

[Evidenca e gate-it, Chrome dhe integritetit të eksporteve](TEST_EVIDENCE.md) · [Matrica CN-01–CN-20](ACCEPTANCE_CRITERIA.md) · [Cikli i komunikimit dhe 14 skenarët sintetikë](COMMUNICATION_LIFECYCLE.md)

Korrigjimet përfshijnë kthimin e dukshëm në inbox, zgjedhjen e kontrolleve aktive në browser, fixture-t e Laboratory/Radiology, një paralajmërim ESLint dhe rakordimin e kërkesës pas invalidimit kur një lexim i mëparshëm është në vazhdim. Testi ekzistues i sesionit tani verifikon edhe refuzimin nga transporti SSE pa bearer. Kontrolli statik i Supabase dallon emrin e eventit `service_requests.created` nga qasja te tabela.

## Problemet dhe kufijtë

Kontrolli online i Expo liston 14 rekomandime versionesh për varësitë e P16.08. Gate-i offline dhe eksportet kaluan me të njëjtin lockfile. Përdorimi në pajisje fizike, VoiceOver, TalkBack, dërgimi me ofrues real dhe infrastruktura reale proxy/CORS mbeten NOT TESTED. Regjistri shënon kufizimin e shtegut lokal të Hermes dhe boshllëqet e hapura ndërmjet domeneve. [Regjistri i integrimit](INTEGRATION_ISSUE_REGISTER.md)

## Rikuperimi dhe hapi tjetër

Arkivat e veçuara gjenden në `Documents/HospitalFlow-One-Backups/Frontend`. Checkpoint-i i ndërmjetëm verifikoi 59 skedarë me ekstraktim. Arkivi kumulativ final dhe manifesti selektiv identifikojnë skedarët lokalë nga baza P16.08. Bundle-i i publikuar P16.08 mbetet i rikuperueshëm. Kualifikimi për publikim dhe provat përfundimtare janë në [raportin final](FINAL_QUALIFICATION.md). [Dorëzimi për P16.09-B](P16_09_B_HANDOFF.md)
