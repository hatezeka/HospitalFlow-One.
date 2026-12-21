# AI_GOVERNANCE — SMART

## Gjendja e verifikuar
Projekti **nuk ka infrastrukturë AI** (asnjë model, asnjë API AI, asnjë çelës). Asnjë funksionalitet nuk do të prezantohet si "AI" nëse nuk ekziston realisht.

## Çfarë do të thotë "Smart" në këtë projekt
Mekanizma **deterministikë** të dokumentuar:
- renditje sipas prioritetit dhe kohës që i vendos serveri (rregulla në SQL, të testuara);
- përmbledhje nga të dhënat ekzistuese (p.sh. drafti i dorëzimit të ndërrimit, i ndërtuar nga SQL);
- templates sipas specializimit, të plotësuar nga mjeku;
- kërkim në katalogë të miratuar (pas G2);
- diktim i tastierës së telefonit (sot) ose STT i pajisjes (pas G1).

## Të ndaluara (pa përjashtim)
Diagnoza autonome; sugjerim barnash ose dozash; vendim trajtimi; matje të shpikura; ndryshim i raportit të miratuar; dërgim i të dhënave klinike ose audios te modele/shërbime të jashtme pa autorizim institucional; pretendim validimi klinik pa evidencë.

## Rregulla për tekstin e konvertuar nga zëri (pas G1)
1. Teksti hyn si DRAFT, i dukshëm dhe i redaktueshëm.
2. Sistemi nuk shton, heq ose riformulon përmbajtje klinike; vetëm e vendos në fushën që zgjedh përdoruesi.
3. Ruajtja përfundimtare kërkon konfirmimin e autorit (mjeku për raportin, infermierja për shënimin).
4. Audio nuk ruhet në server.
5. Nëse STT-ja e pajisjes dërgon audio te ofruesi i sistemit operativ (p.sh. Android), kjo shënohet qartë dhe kërkon miratim para aktivizimit.
