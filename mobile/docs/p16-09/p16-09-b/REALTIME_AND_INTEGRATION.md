# Realtime dhe integrimi

`CommunicationProvider` lidh AppState me coordinator-in. Kalimi në inactive/background mbyll stream-in dhe ndal punën e tij. Në rikthim, `SessionController` kombinon riverifikimet e së njëjtës gjeneratë dhe kontrollon sesionin, anëtarësinë dhe lejet aktuale. Pas një rikthimi të vlefshëm hapet një stream me snapshot të ri dhe cursor fillestar bosh. Brenda të njëjtit interval foreground, ndërprerja e rrjetit përdor backoff dhe cursor-in e fundit të rakorduar. Rikthimi i OS nuk nënkupton ekzekutim në sfond.

Një përfundim nga rikthimi i vjetër nuk hap stream pas një kalimi tjetër në sfond, dispose, logout ose kontekst të ri. Parser-i e kufizon në 128 numrin e kornizave të prodhuara nga një lexim, përveç kufijve egzistues për rreshtin dhe frame-in. Cursor-i vjen nga serveri dhe trajtohet si opak. HTTP lexon gjendjen autoritative dhe SSE nuk shërben si burim vendimesh klinike ose garanci dorëzimi.

P15 e P16.09-A mbulojnë 25 operacionet. Verifikimet ndërmjet domeneve ruajnë projeksionet sintetike për Patient, Nursing, Doctor, Appointments, Cleaning, Ambulance, Dispatch, Emergency Team, Transport, Equipment, Laboratory, Radiology, Pharmacy dhe Nutrition. Testet e Laboratory dhe Radiology kontrollojnë gjendjen para/pas konfirmimit të njoftimit. Në Nutrition një njoftim kontekstual dhe receipt-i janë veprime të pavarura. Lidhjet e autorizuara nga inbox kërkojnë provë ose gjurmë të burimit dhe ruajnë kufijtë e anëtarësisë. Skenarët pa projeksion P15 ruajnë pritshmërinë pa njoftim sintetik.

| Çështja | Statusi i integrimit |
| --- | --- |
| INT-48 dhe INT-58 | Ndarja e komandave ushtrohet me fixture. Verifikimi fund-më-fund i release-it mbetet P17. |
| INT-80 | Ruhet ndarja e njoftimit dhe receipt-it në Nutrition. Materializimi real mbetet P17. |
| INT-59, INT-70, INT-81 | Ruajnë gjendjen e hapur historike. |
| MOB-EM-12, MOB-PH-12 | Ruajnë klasifikimin PARTIAL. |
| Autorizimi i vërtetë, provider, TLS/Proxy | Pranim në P17 me identitete sintetike dhe shërbimin e izoluar. |

[Regjistri historik](../../p16-08/INTEGRATION_ISSUE_REGISTER.md) · [Protokolli P15](../../../contracts/narrative/P15-9e1367c/docs/architecture/realtime-integration-contracts.md)
