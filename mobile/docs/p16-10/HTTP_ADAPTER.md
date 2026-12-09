# Adapteri HTTP

Klienti i gjeneruar zgjedh metodën, URL-në, path/query, schema dhe statuset. Runtime përdor Fetch platformor me `credentials: omit`, `cache: no-store` dhe `redirect: error`. Afati prej 15 s mbulon marrjen e token-it, kërkesën dhe leximin e body-t. Anulimi para transmetimit nuk shënon rezultat të pasigurt. Pas nisjes së mutacionit, anulimi ose timeout-i ruan mundësinë e efektit të kryer. Klienti nuk riprovon automatikisht. CommandRunner zbaton idempotencën e publikuar dhe e lë reconciliimin te operacioni i autorizuar.

Prova loopback ushtron klientin e tipizuar me HTTP real dhe përgjigje sintetike. Ajo verifikon bearer-in, rrugën, request ID, përgjigjen e dëmtuar, ridrejtimin dhe vonesën në marrjen e token-it. W73 ushtron mbrojtjen nga redirect në eksportin Web.
