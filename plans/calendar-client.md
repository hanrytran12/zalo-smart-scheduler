# Plan: calendar-client (Account-Scoped Idempotent Google Calendar Client & Fallback)

## Acceptance Criteria
1. Google Calendar Template URL builder (`src/calendar/template-url.ts`) normalizes timestamps to canonical UTC (`YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ`), encodes title/location via `URLSearchParams`, and verifies output via `isAllowedCalendarLinkUrl` (AC-06).
2. OAuth client (`src/calendar/oauth-client.ts`) wraps `chrome.identity.getAuthToken`/`removeCachedAuthToken` with fixed least-privilege `calendar.events.owned` scope (zero scope widening), performs at most 1 silent refresh on HTTP `401`, revokes tokens via `POST https://oauth2.googleapis.com/revoke` (`assertAllowedOAuthRevokeEndpoint`, zero query params, `redirect: "error"`), rotates `authEpochId`, and never leaks OAuth tokens.
3. Fail-closed account binding (`src/calendar/account-resolver.ts`) distinguishes `verified` vs. `unverified` identity without treating `creator`/`organizer` email or calendar `summary` as guaranteed account identity, failing closed with `UNVERIFIED_ACCOUNT` + Template URL fallback when identity cannot be verified (Rev 3.1 Section 3A).
4. Idempotent Calendar client (`src/calendar/event-matcher.ts`, `src/calendar/calendar-http.ts`, `src/calendar/write-ledger.ts`, `src/calendar/reconciler.ts`, `src/calendar/calendar-client.ts`) persists `saving` ledger entries before outbound HTTP calls (zero network calls inside `OrderedLockCoordinator` locks), coalesces concurrent double-clicks/writes onto 1 event using canonical-UTC lowercase base32hex IDs (timezone-equivalent offsets produce identical IDs), reconciles HTTP `409`/lost-response/SW-restart via `GET /events/{id}` + intent verification (`cancelled`/`mismatch` fail closed), and halts prior-account reconciliation immediately on disconnect or account switch (`abandoned_account_switch`, zero cross-account API calls) (AC-15, AC-16, AC-17, AC-18).

## Planned Files
- `src/calendar/template-url.ts`
- `src/calendar/oauth-client.ts`
- `src/calendar/account-resolver.ts`
- `src/calendar/event-matcher.ts`
- `src/calendar/calendar-http.ts`
- `src/calendar/write-ledger.ts`
- `src/calendar/reconciler.ts`
- `src/calendar/calendar-client.ts`
- `tests/calendar-client-auth-and-fallback.test.ts`
- `tests/calendar-client-idempotency.test.ts`
- `tests/calendar-client-edge-cases.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, named exports only, and `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings.
3. `npm test` (`vitest run`) executes all deterministic offline tests using mocked Chrome Identity/Storage/HTTP (`0` real credentials, `0` live API calls, `0` failures, `0` skipped).
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
