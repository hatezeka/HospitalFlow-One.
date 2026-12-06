# Typed OpenAPI client (MOB-NAV-06)

## Generation

| | |
|---|---|
| Source | `../docs/architecture/openapi.json` (read-only, backend-owned), OpenAPI 3.1.2, 76 operations, SHA-256 `ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4` |
| Generator | `mobile/scripts/generate-api-client.mjs` (dependency-free Node script) |
| Output | `src/services/api/generated/openapi.generated.ts` (6001 lines; header records the source SHA; `API_CONTRACT_SHA256`, `API_CONTRACT_VERSION`) |
| Regenerate | `npm run api:generate` |
| Drift check | `npm run api:check` — regenerates in memory and exits non-zero if the committed output differs (part of `npm run validate`) |

Why no third-party generator: `openapi-typescript` 7.x declares a
`typescript ^5` peer dependency, which conflicts with this project's
TypeScript 6 and would break `npm ci`. The script is deterministic (sorted
keys, no timestamps) and emits:

* `Schema_<Name>` types for `components.schemas`;
* `Operations[operationId]`: path / query parameters, request body and every
  declared response body;
* `OPERATIONS[operationId]`: method, path template, required headers
  (`X-Hospital-Id`, `Idempotency-Key`), success statuses and
  `x-authorization` (used by permission presentation).

Exact decimals and timestamps remain `string`; JSON-Schema constraints with
no TypeScript equivalent (`pattern`, bounds, `not`) are left to the server.

## Client (`src/services/api/client/api-client.ts`)

`createApiClient({ baseUrl, getAccessToken, fetch?, timeoutMs?, createRequestId? })`
→ `call(operationId, { pathParams, query, body, hospitalId, idempotencyKey, signal, validate })`
→ `ApiResult<T>`.

| Concern | Behaviour |
|---|---|
| Authentication | `Authorization: Bearer <token>` from the provider session; no token ⇒ no request (`unauthenticated`) |
| Hospital | `X-Hospital-Id` only where the contract requires it; must be a valid nonzero UUID, otherwise `invalidRequest` before sending |
| Correlation | `X-Request-Id` (UUID v4) sent; the server-returned id is kept for support references |
| Idempotency | `Idempotency-Key` required where the contract requires it |
| Timeout | default 15 s, capped at 60 s ⇒ `timeout` |
| Cancellation | caller `AbortSignal` ⇒ `aborted` (never shown as an error) |
| Validation | every success body passes a runtime validator, else `invalidResponse` |
| Errors | `PresentableError` (code, category, message key, request id); server text never shown |
| Unknown outcome | `TRANSACTION_OUTCOME_UNKNOWN`, or network loss / timeout / unexplained 5xx on a write ⇒ `outcomeUnknown: true` |
| Retries | none, automatic or hidden; unsafe mutations are never retried |
| Transport | `credentials: 'omit'`, `cache: 'no-store'`; nothing logged |

Failure kinds: `http`, `network`, `timeout`, `aborted`, `invalidResponse`,
`unauthenticated`, `invalidRequest`.

Identity operations are wrapped by `src/services/identity/identity-api.ts`
(strict validators for `/auth/me`, `/identity/profile`,
`/identity/hospitals`, `/hospitals/context`, `/hospitals/permissions`).

Tests: `api-client.test.ts` (25), plus the controller and provider suites.
