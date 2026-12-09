# Kualifikimi i sigurisë

Base URL, autentikimi dhe profili validohen përpara ndezjes së shërbimeve. Asnjë credential nuk vendoset në query, dhe klientët refuzojnë ridrejtimet e kërkesave të autentikuara. Fixture-t nuk injektohen nga runtime. Asnjë test nuk përdori pacientë realë, Supabase remote ose databazën ekzistuese. Authorization mbetet server-authoritative. Verifikimi RLS dhe konfigurimi TLS/CORS fund-më-fund kalojnë te mjedisi i miratuar P17. [Provat](TEST_EVIDENCE.md)

Skanimi kontrolloi 506 skedarë JS/HTML të Web për marker-a kredencialesh. Disassemblimi i dy eksporteve Hermes identifikoi vetëm përdorimet e prefiksit të validatorit sb_secret_, pa vlera kredencialesh që përputhen me modelin. Skanimi binar i papërpunuar dukej sikur bashkonte prefiksin me vargjet fqinje; përputhjet ishin identike me P16.09-B. Evidenca e ruajtur përfshin security-inventory.json.
