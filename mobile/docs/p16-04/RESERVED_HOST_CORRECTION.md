# Reserved-host validation correction (MOB-PAT-18)

## Gap (from P16.03)

`supabase-config.ts` rejected `example.com` / `.net` / `.org` only as exact
names, so `project.example.com` passed a release build. Neither validator
removed a trailing root dot (`example.com.` passed), recognised loopback
beyond `127.0.0.1` / `[::1]` (`127.0.0.2`, `[::ffff:7f00:1]` passed),
rejected the unspecified address (`0.0.0.0`, `[::]`) or empty labels.

## Correction

New `src/config/host-policy.ts`, shared by `supabase-config.ts` and
`api-config.ts`:

* `normalizeHostname`: lower case, one trailing root dot removed, empty
  labels rejected as `malformed`; bracketed IPv6 kept as serialised.
* `isLoopbackHost`: `localhost` and `*.localhost`, 127.0.0.0/8, `[::1]`,
  IPv4-mapped loopback.
* `isUnspecifiedHost`: `0.0.0.0`, `[::]`.
* `isReservedHost`: TLDs `invalid`, `example`, `test`, `localhost` (also as a
  bare label) and `example.com/.net/.org` with every subdomain; never applied
  to IP literals.
* Release builds reject any of the above as `placeholder`; the API validator
  also rejects the emulator alias `10.0.2.2` in release.

Preserved: development exceptions (plain HTTP to `localhost`, `127.0.0.1`,
`[::1]`; plus `10.0.2.2` for the API only), HTTPS requirement, rejection of
credentials / query / fragment, key checks including `service_role` /
`sb_secret_` rejection. Issues still name only the variable and the problem,
never the value. The API base URL is rebuilt from the normalised host.

Tests: `src/config/reserved-host.test.ts` (exact names, subdomains, mixed
case, trailing dot, IPv4 / IPv6 loopback forms, mapped IPv6, unspecified
addresses, malformed URLs, dev exceptions, valid HTTPS, privileged-key
rejection, API cases).

Scope statement: this decides whether a configured base URL can be a real
deployment. It is **not** SSRF protection or a network control, and DNS
rebinding or private address ranges are out of scope.
