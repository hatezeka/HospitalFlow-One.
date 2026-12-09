# Arkitektura

RootLayout ndërton SessionController pas validimit të auth, base URL dhe profilit. Runtime wiring furnizon klientin e gjeneruar dhe adapterin SSE me të njëjtin adapter platformor Fetch. Web përdor Fetch të shfletuesit, ndërsa Android/iOS zgjedhin expo/fetch. JSON zbaton statuset dhe validimin e përgjigjeve të operacionit. SSE dekodon frame-et veçmas. Vendimet e lejeve dhe të spitalit mbeten te identiteti dhe API-ja autoritative. Runtime-i ka një rrugë ekzekutimi për çdo profil. Fixture-t ekzistojnë në harness dhe në teste.
