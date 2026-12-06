# P16.01 — Mobile architecture and design system

HospitalFlow One mobile foundation inside the canonical `mobile/` Expo app.
This package adds a reusable design system, light/dark themes, Albanian/English
localization, accessibility foundations, permission-presentation and API
boundaries, and a development-only showcase. It does **not** add feature
screens, call the backend or change the existing MVP screens.

| Document | Purpose |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Mobile architecture specification, directory layout, dependency decisions |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Design-system rules and component usage examples |
| [DESIGN_TOKENS.md](DESIGN_TOKENS.md) | Generated token reference with contrast ratios |
| [LOCALIZATION.md](LOCALIZATION.md) | Albanian/English localization guide |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | Accessibility implementation, automated evidence, manual checks still required |
| [SECURITY_AND_API_BOUNDARIES.md](SECURITY_AND_API_BOUNDARIES.md) | Security, identity/permission presentation and API integration boundaries |
| [RECONCILIATION_PLAN.md](RECONCILIATION_PLAN.md) | Existing mobile work, legacy Supabase access, proposed file-level integration, parallel-development rules |
| [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md) | P16.01 engineering report and MOB-ARCH-01…20 acceptance matrix (Albanian) |
| [screenshots/](screenshots/) | Real screenshots of the running showcase (web, 390×844 @2x) |

## Commands (run inside `mobile/`)

```bash
npm ci                     # reproducible install from package-lock.json
npm run typecheck          # tsc --noEmit (strict, includes tests)
npm run lint:p16           # ESLint on all P16.01 code, zero warnings allowed
npm run lint               # expo lint on the whole app
npm run lint:full          # ESLint on the whole app, zero warnings allowed (P16.01.01)
npm test                   # Jest + React Native Testing Library
npm run test:ci            # CI mode with coverage
npm run contracts:check    # fail if permission/error-code snapshots drift from backend sources
npm run contracts:sync     # regenerate the snapshots after the backend publishes new contracts
npm run validate           # typecheck + lint:full + contracts:check + test:ci
npx expo start             # then open /dev/design-system (development builds only)
```

The showcase lives at the route `/dev/design-system`. It exists only when
`__DEV__` is true; release bundles do not contain it (verified, see report).
Set `EXPO_PUBLIC_HF1_SHOWCASE=false` to hide it during development.

### Running the app on web without a `.env` (updated in P16.01.01)

Since P16.01.01, `lib/supabase.ts` validates configuration lazily, on first
use (`getSupabase()`), instead of throwing at import time. No placeholder
values and no `--experimental-webstorage` are needed: `npx expo start --web`
and `npx expo export --platform web` work without a `.env`. Without valid
configuration the home screen fails closed (configuration error, no sign-in);
the showcase at `/dev/design-system` is unaffected. See
[`../p16-01-01/ENVIRONMENT_CONFIGURATION.md`](../p16-01-01/ENVIRONMENT_CONFIGURATION.md).
Never commit `.env` files and never point a development session at a real
project without authorization.
