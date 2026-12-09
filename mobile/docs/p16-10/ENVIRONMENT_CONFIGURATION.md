# Konfigurimi i mjedisit

Vendos `EXPO_PUBLIC_HF1_ENVIRONMENT=integration`, `EXPO_PUBLIC_HF1_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL` dhe `EXPO_PUBLIC_SUPABASE_ANON_KEY` me vlerat e mjedisit sintetik TLS të miratuar. Auth dhe API validohen përpara krijimit të klientëve. Vlera e çelësit duhet të jetë publike; server secrets dhe service-role keys mbeten te serveri. Base URL mund të përfshijë prefiks të proxy-t. Gjeneratori siguron rrugën e operacionit. Shmang dyfishimin e `/api/v1`.

- Web development dhe iOS Simulator mund të përdorin endpoint loopback HTTP vetëm kur validuesit e lejojnë dhe build-i është development. Në Web lejo origjinën dhe header-at sipas kontratës së mjedisit.
- Për Android Emulator, API-ja development mund të përdorë alias-in `10.0.2.2` të host-it. Auth përdor hostname TLS të arritshëm nga emulatori.
- Në pajisje fizike përdor DNS të mjedisit të izoluar dhe certifikatë TLS të besuar nga pajisja. Loopback është ai i pajisjes.
- Profili `production` është parazgjedhja konservative kur variabla mungon. Kërkon TLS. `synthetic` është për gate-in dhe harness-in, me origjina prove të përcaktuara dhe pa rrugë alternative ndaj Fetch.

Pas miratimit të mjedisit, nga `mobile/` përdor `npm ci`, vendos variablat më sipër në shell dhe ekzekuto `npx expo start --clear`. Për Web përdor `npx expo start --web --clear`. Para hyrjes verifiko certifikatën dhe statusin e aprovuar `/health/ready` të shërbimit. Provo identitet sintetik dhe zgjidh anëtarësinë e dhënë nga serveri. [Dorëzimi](P17_HANDOFF.md)
