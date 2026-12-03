# Independent Evaluation Report — `calendar-client` (Iteration 1)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `calendar-client` (`Account-Scoped Idempotent Google Calendar Client & Fallback`)
- **Run ID**: `run-20261203182929-bd660d3d`
- **Iteration**: `1` (`calendar-client-iter-1`)
- **Evaluated At**: `2026-12-03T18:54:00.000Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:2b87d45281978202f985d29f35489b03b954e16de914949b846b4bba813cab82` (`168` files — verified verbatim before and after `npm run build` via `npx harness snapshot --json`, matching handoff packet and `feature_list.json`)
- **Bound `gitHead`**: `14c234465f8d30fad85dffdd2f26a15c30ea2489` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `approvedExpansions: []` across 17 checked files)
- **JSON Record**: `evaluations/evaluation-record-calendar-client-iter-1.json`
- **Verdict**: **`FAIL`** (Overall Average: `4.11 / 5.00`, Minimum Score: `2` on `verificationMechanisms`, Evidence Quality: `4 / SPECIFIC`, Blocking Issues: `5`, Automatic FAIL Triggers: `1`)

> All 11 mandatory CLI checks pass (`exit 0`), all 64 offline tests (including all 8 verbatim `calendar-client` tests) pass, static hygiene is spotless (`over200=0`, `crTotal=0`, `0` `any`, named exports only, `0` circular imports, `100755` executable bits), and core happy paths (UTC Template URL, fail-closed `resolveAccountBinding` refusing `creator`/`organizer`/`summary` spoofing, `POST /revoke` body-only with `redirect: "error"`, lock ordering `L1 -> L2 -> L6` with zero `fetch` inside locks, concurrent double-click coalescing, and two-client 409 race) work cleanly. However, independent adversarial probing reproduced **5 concrete blocking defects** (`B1`–`B5`) spanning ledger state corruption on same-account reconnect, post-wipe stale writes clobbering `unknown_external_outcome`, double silent `401` token refresh on `resumedFromSaving`, a `10s` vs. documented `8s` Calendar timeout budget (plus unguarded `NaN`/unbounded timeout config), and `connect()` acquiring OAuth tokens and executing HTTP requests before checking `TrustedStorageBarrier`.

---

## 2. Independent Verification Command Matrix

All 11 verification commands were executed freshly on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:2b87d45281978202f985d29f35489b03b954e16de914949b846b4bba813cab82`, `fileCount: 168`, `gitHead: 14c234465f8d30fad85dffdd2f26a15c30ea2489` (invariant pre/post build). |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "calendar-client"`, `activePhase: "awaiting_review"`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 17 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed 20 modules in `169ms` with `0` warnings. |
| 6 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `15` test files passed, `64` passed / `0` failed / `0` skipped; verbose run reproduced all `8/8` new test names in `evaluation-request.md` verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Static Hygiene & Code Inspection

Independently inspected all 8 newly created modules under `src/calendar/`, both new test files, `plans/calendar-client.md`, `evaluation-request.md`, and `loop-state.md`:

- **Line counts (strict `< 200` lines; `71` total scanned files, `over200 = []`, `crFiles = []`)**:
  - `src/calendar/template-url.ts`: `31` lines (`0` CR)
  - `src/calendar/oauth-client.ts`: `95` lines (`0` CR)
  - `src/calendar/account-resolver.ts`: `118` lines (`0` CR)
  - `src/calendar/event-matcher.ts`: `83` lines (`0` CR)
  - `src/calendar/calendar-http.ts`: `154` lines (`0` CR)
  - `src/calendar/write-ledger.ts`: `189` lines (`0` CR)
  - `src/calendar/reconciler.ts`: `196` lines (`0` CR)
  - `src/calendar/calendar-client.ts`: `195` lines (`0` CR)
  - `tests/calendar-client-auth-and-fallback.test.ts`: `177` lines (`0` CR)
  - `tests/calendar-client-idempotency.test.ts`: `190` lines (`0` CR)
  - `plans/calendar-client.md`: `26` lines (`0` CR)
  - `evaluation-request.md`: `38` lines (`0` CR)
  - `loop-state.md`: `20` lines (`0` CR)
- **Strict TS & Module Graph**: `0` `any`, `0` default exports (named exports only), `0` circular imports across all `41` `src/` TS/TSX files; `.sh` executable bits confirmed `100755` via `git ls-files --stage`.
- **Lock Ordering Audit (`src/calendar/write-ledger.ts`)**: All lock acquisitions strictly ascend (`L1 -> L2`, `L1 -> L6`, `L1 -> L2 -> L6`, `L6`) with zero outbound `fetch()` calls inside any lock.
- **Verified Strengths (Confirmed via Isolated Probes 7–10)**:
  - `buildCalendarTemplateUrl`: identical canonical UTC `YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ` across `+07:00`, `Z`, and `-05:00`; safely encodes Vietnamese slashes/ellipses (`15/12...`, `123/45`) and query-injection titles (`&token=secret&key=123`); trims/omits whitespace-only `location`; rejects incomplete drafts via `CompleteEventDraftSchema.parse`.
  - `parseFetchedEvent` & `verifyFetchedEventMatchesIntent`: strips unsafe `htmlLink` (`javascript:`, `evil.com`, `?token=leak`) to `null`; rejects all-day `start.date` events and summary/time mismatches as `EVENT_ID_COLLISION`; rejects `cancelled` as `EVENT_PREVIOUSLY_CANCELLED`.
  - `calendar-http.ts`: rejects non-base32hex (`wxyz999`) and traversal (`../evil`) IDs; enforces `redirect: "error"`; classifies real timer timeout as `timeout`.
  - `oauth-client.ts`: form-encodes special token chars (`ya29.a+b/c=d&e`) in `POST /revoke` body only; still completes remote revoke if `removeCachedAuthToken` throws; handles `null` token and pre-aborted signals cleanly.
  - Multi-instance race (`Probe 8`): two independent `GoogleCalendarClient` instances sharing storage & locks racing on timezone-equivalent drafts produce `1` unique Calendar event and both resolve `ok: true` with identical `calendarEventId`.
  - Batch reconciliation (`Probe 9`): mid-batch `401` refreshes once and propagates `tok-fresh` to subsequent entries; mid-batch Account A -> Account B switch rejects entry 2 commit and abandons entry 3 with `0` cross-account HTTP calls.

---

## 4. Blocking Issues (Must Fix Before PASS)

### B1. Same-account disconnect/reconnect corrupts persisted `"saved"` ledger records into `"abandoned_account_switch"` and permanently blocks user retries for 30 days
- **Locations**: `src/calendar/write-ledger.ts` (lines `125–134`) and `src/calendar/calendar-client.ts` (lines `132–135`).
- **Independent Reproduction (`Probe 1A` & `Probe 1B`)**:
  1. **Saved-record corruption (`Probe 1A`)**: Account A (`acct-A`, `epoch-A1`) saves event `E1` (`zss_event_writes_v1[id].state === "saved"`). User disconnects (`epoch-disc`) and reconnects the **same verified Account A** (`acct-A`, `epoch-A2`). User clicks Save on `E1` again:
     - Observed: `beforeState: "saved"` -> `retryOk: false`, `retryErrorCode: "ACCOUNT_SWITCHED"` -> **`afterState: "abandoned_account_switch"`** (the `"saved"` ledger entry was overwritten/corrupted!).
  2. **Permanent retry wedge (`Probe 1B`)**: Account A (`acct-A`, `epoch-A1`) fails a write on network drop (or `AUTH_REQUIRED`), user disconnects (`epoch-disc` -> `abandoned_account_switch`) and reconnects **same Account A** (`acct-A`, `epoch-A2`) to recover, and explicitly clicks Save on `E2`:
     - Observed: `retriedOk: false`, `retriedErrorCode: "ACCOUNT_SWITCHED"`, `retriedMessage: "Write cancelled before dispatch"`. Because `calendarEventId` is deterministic per `(providerAccountId, calendarId, ...)` and `abandoned_account_switch` is retained for 30 days, the user is permanently locked out of saving `E2` even after reconnecting their own account.
- **Root Cause**: `persistSavingBeforeCall()` evaluates `evaluateReconciliationEligibility(existing.accountScope, liveSession)` (which rejects `AUTH_EPOCH_ROTATED` even when `providerAccountId` and `calendarId` match!) **before** checking `existing.state === "saved"`, and applies background-reconciliation epoch restrictions to explicit fresh user-confirmed writes in a new `authEpochId`. Similarly, `calendar-client.ts:133` gates the `existing.state === "saved"` fast path on `evaluateReconciliationEligibility` (which rejects same-account epoch rotation).
- **Required Fix**:
  - In `calendar-client.ts:132–135` and `write-ledger.ts:125–138`: distinguish **different account / unverified scope** from **same verified `(providerAccountId, calendarId)` in a newer `authEpochId`**.
  - If `existing.accountScope.bindingStatus !== "verified"` or `existing.accountScope.providerAccountId !== liveSession.binding.providerAccountId` or `existing.accountScope.calendarId !== liveSession.binding.calendarId`: fail closed (do not overwrite another account's entry).
  - If `existing` belongs to the **same verified `(providerAccountId, calendarId)`**:
    - If `existing.state === "saved"`: preserve `"saved"` untouched and return `{ action: "already_saved", entry: existing }` (never overwrite `"saved"` with `"abandoned_account_switch"`).
    - If `existing.state === "saving"` and `existing.accountScope.authEpochId === liveSession.authEpochId`: resume reconciliation (`resumedFromSaving: true`).
    - Otherwise (same verified account in a new `authEpochId` retrying after `"abandoned_account_switch"`, `"unknown_external_outcome"`, or prior-epoch `"saving"`): permit the explicit user-confirmed write to proceed with `candidate`'s new `authEpochId` and `resumedFromSaving: false` (so `POST` executes; if already present on Google for this account, HTTP `409` + `GET /events/{id}` + intent match reconciles cleanly or fails closed on `cancelled`/`mismatch`).
  - Add deterministic unit tests for both Probe 1A (saved -> disconnect -> reconnect same account -> deduplicated `saved`, ledger remains `"saved"`) and Probe 1B (failed/abandoned -> disconnect -> reconnect same account -> explicit retry succeeds).

### B2. Post-wipe stale storage mutation via unguarded `markEntryAbandoned()` overwrites retention-protected `"unknown_external_outcome"` with evictable `"abandoned_account_switch"`
- **Locations**: `src/calendar/write-ledger.ts` (lines `176–188`) and `src/calendar/reconciler.ts` (lines `77–81`, `126–130`, `150–152`).
- **Independent Reproduction (`Probe 2`)**:
  - Account A starts `createEventIdempotent()`. While `POST` is in flight, `executeSafeRevokeAndWipe()` runs (`wipeGeneration: 0 -> 1`, `AUTH_SESSION` -> `disconnected`, `zss_event_writes_v1[id].state` -> `"unknown_external_outcome"`, which `retention.ts:31` protects from eviction per `docs/ARCHITECTURE.md:29`).
  - `POST` returns HTTP `409` -> `verifyConflictOrResumedEntry()` sees ineligible `live.session` and calls `deps.ledger.markEntryAbandoned(entry.calendarEventId)` without checking `wipeGeneration` or `existing.state === "saving"`.
  - Observed: `stateAfterWipe: "unknown_external_outcome"` -> **`stateAfterConflictHandler: "abandoned_account_switch"`**.
- **Root Cause**: `markEntryAbandoned()` acquires only `L6_EVENT_WRITES` and unconditionally overwrites `store.entries[calendarEventId]` regardless of `existing.state` (could already be `"unknown_external_outcome"` after wipe or `"saved"` from a concurrent commit) or `wipeGeneration`. And `verifyConflictOrResumedEntry()` fails to check `live.wipeGeneration !== params.expectedGeneration` before mutating storage.
- **Required Fix**:
  - In `verifyConflictOrResumedEntry()`: if `live.wipeGeneration !== params.expectedGeneration`, do **not** mutate storage at all — return `ACCOUNT_SWITCHED` / `unknown_external_outcome` immediately.
  - In `CalendarWriteLedger.markEntryAbandoned()` (e.g., `markSavingEntryAbandonedIfGenerationMatches(calendarEventId, expectedGeneration, expectedEntryEpochId)`): acquire `L2_SETTINGS_CONSENT -> L6_EVENT_WRITES` (ascending), abort without writing if `wipeGeneration !== expectedGeneration`, and only transition when `existing !== undefined && existing.state === "saving" && existing.accountScope.authEpochId === expectedEntryEpochId`.
  - Add a unit test invoking `executeSafeRevokeAndWipe()` mid-flight during a `409` `POST` (and during `reconcilePendingWrites()`) asserting `zss_event_writes_v1[id].state` remains `"unknown_external_outcome"`.

### B3. `resumedFromSaving` discards refreshed OAuth token on `404` and triggers 2 silent `401` token refreshes in a single `createEventIdempotent()` call (Rubric Auto-FAIL #4)
- **Locations**: `src/calendar/calendar-client.ts` (lines `155–165`, `174–181`) and `src/calendar/reconciler.ts` (lines `50–107`).
- **Independent Reproduction (`Probe 3`)**:
  - Entry `E1` is in `state: "saving"` after a dropped `POST` that never reached Google. User retries `createEventIdempotent()` with stale cached token `"tok-stale"`.
  - `verifyConflictOrResumedEntry()` runs `GET /events/{id}` with `"tok-stale"` -> `401` -> calls `refreshTokenOnce("tok-stale")` -> gets `"tok-fresh-4"` -> retries `GET` -> `404` -> returns `"NOT_FOUND_ON_REMOTE"` (discarding `"tok-fresh-4"`!).
  - `calendar-client.ts:163` then calls `insertCalendarEvent()` with the original stale `"tok-stale"`, hits a second `401`, and triggers a **second** `removeCachedAuthToken("tok-stale")` + `refreshTokenOnce`!
  - Observed: `removedTokensCount: 2`, `authHeadersDuringRetry: [GET tok-stale, GET tok-fresh-4, POST tok-stale, POST tok-fresh-5]`.
- **Root Cause**: `verifyConflictOrResumedEntry()` returns bare `"NOT_FOUND_ON_REMOTE"` without returning the refreshed token or whether the single silent-refresh budget was already consumed, and `calendar-client.ts` passes stale `token` into `runWithSingleTokenRefresh()` again (same budget-doubling risk applies to `POST 401 -> refresh -> POST 409 -> GET 401 -> 2nd refresh`).
- **Required Fix**:
  - Track a shared per-call token/refresh state (e.g., `{ token: string; refreshed: boolean }`) across `resumedFromSaving` `GET`, `POST`, and `409` `GET` inside `executeIdempotentWrite()` so: (a) a token refreshed during `GET` is reused on `POST`, and (b) at most **1** silent `refreshTokenOnce()` executes across the entire `createEventIdempotent()` call.
  - Add a unit test reproducing `resumedFromSaving` + `401` -> `404` -> `POST` confirming `removeCachedAuthToken` is called at most once and `POST` uses the refreshed token immediately.

### B4. Default Calendar timeout (`10,000ms`) contradicts documented `8s` budget and lacks `Number.isFinite` / upper-bound clamping (Rubric Auto-FAIL #4)
- **Locations**: `src/calendar/calendar-client.ts` (lines `33`, `66`), `src/calendar/oauth-client.ts` (line `32`), `src/calendar/account-resolver.ts` (line `51`), `src/calendar/calendar-http.ts` (lines `51`, `120`).
- **Independent Reproduction (`Probe 4`)**:
  - `docs/PRODUCT.md:23` specifies `8s/Calendar call` and `docs/RELIABILITY.md:17` specifies `Calendar 8s/request`. While `oauth-client.ts:5` and `account-resolver.ts:6` correctly define `8_000`, `GoogleCalendarClient` sets `DEFAULT_CALENDAR_TIMEOUT_MS = 10_000` and passes `this.timeoutMs` (`10_000`) to `oauth`, `resolveAccountBinding`, `insertCalendarEvent`, and `getCalendarEventById`, overriding the `8s` cap everywhere.
  - Passing `timeoutMs: Number.NaN` evaluates `Math.max(50, NaN)` to `NaN` (`setTimeout(..., NaN)` aborts immediately); passing `timeoutMs: 999_999` leaves the timeout unbounded (`999_999ms`).
- **Required Fix**:
  - Change `DEFAULT_CALENDAR_TIMEOUT_MS` to `8_000` (`MAX_CALENDAR_TIMEOUT_MS = 8_000`) and normalize timeout inputs with `Number.isFinite(raw) ? Math.min(8_000, Math.max(50, Math.floor(raw))) : 8_000` consistently across `calendar-client.ts`, `oauth-client.ts`, `account-resolver.ts`, and `calendar-http.ts`.
  - Add a unit test verifying default `8_000ms` timeout, `NaN` fallback to `8_000ms`, and upper clamping `<= 8_000ms`.

### B5. `GoogleCalendarClient.connect()` acquires OAuth token and sends outbound Calendar HTTP request before checking `TrustedStorageBarrier`
- **Location**: `src/calendar/calendar-client.ts` (lines `76–86`).
- **Independent Reproduction (`Probe 5`)**:
  - With a rejecting `TrustedStorageBarrier` (`setAccessLevel` throws), calling `client.connect("epoch-fail", true)` invoked `identity.getAuthToken({ interactive: true })` (`1` call) AND sent `GET https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1` with `Authorization: Bearer tok-secret` (`1` HTTP call) **before** failing at line `82` (`saveAuthSessionAndAbandonIneligible`) with `StorageIsolationError`.
- **Root Cause**: `connect()` does not call `barrier.ensureReady()` prior to OAuth token acquisition and `resolveAccountBinding()`. This violates `docs/ARCHITECTURE.md:19` ("Credential-dependent reads/writes fail closed until initialization succeeds").
- **Required Fix**:
  - Enforce `await this.ledger.ensureBarrierReady("calendar-connect")` (or `await this.barrier.ensureReady("calendar-connect")`) at the top of `connect()` before calling `this.oauth.getToken()` or `resolveAccountBinding()`, and add a unit test verifying `0` `getAuthToken` calls and `0` HTTP calls when the storage barrier rejects.

---

## 5. Non-Blocking Notes (Optional Polish for Iteration 2)
- **NB1 (`evaluation-request.md`)**: Include verbatim `snapshotHash`, `fileCount`, and `gitHead` in `evaluation-request.md` per `maker-prompt.md` Step 5 and `checker-prompt.md` Task 1 (`runId` and `iterationId` were present, and `snapshotHash` was bound in `feature_list.json`, but `evaluation-request.md` omitted the hashes/fileCount).
- **NB2 (`src/calendar/calendar-client.ts:182–184`)**: On a fresh (non-resumed) `POST` returning `confirmed_not_created` (`401`/`403`), the ledger entry remains stuck in `state: "saving"` (never evicted by retention and needlessly queried via `GET` on subsequent SW restarts). Consider clearing or marking a fresh non-resumed `saving` entry cleanly (guarded by `wipeGeneration` + `authEpochId`) when `writeOutcome === "confirmed_not_created"`.
- **NB3 (`src/calendar/reconciler.ts:166–184`, `account-resolver.ts:88`, `calendar-http.ts:59`, `event-matcher.ts:60`)**: Check `commit.committed` before incrementing `summary.readyForRetry`/`summary.failedClosed` in `reconcilePendingWritesBatch`; cap `verifiedId.trim().length <= 128` in `resolveAccountBinding` so oversized probe IDs fail closed instead of throwing `ZodError`; trim `draft.location` in `insertCalendarEvent` consistently with `template-url.ts`; compare `fetched.status.toLowerCase() === "cancelled"` in `verifyFetchedEventMatchesIntent`.
- **NB4 (File length headroom)**: `reconciler.ts` (`196` lines), `calendar-client.ts` (`195` lines), and `write-ledger.ts` (`189` lines) are near the strict `< 200`-line limit; keep all files strictly `< 200` lines when applying Iteration 2 fixes.

---

## 6. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit`, `vite build` (0 warnings), `vitest` (64/64) exit `0`; strict TS, named exports only, `0` `any`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **4 / 5** | Concise `< 200` line plan/docs/sources with pure LF; `-1` because `calendar-client.ts` drifts from documented `8s` timeout (`10s`) and `evaluation-request.md` omitted verbatim `snapshotHash`/`fileCount`/`gitHead`. |
| 4. State Management | **3 / 5** | Canonical Harness state passes `harness verify`, but `CalendarWriteLedger` has two concrete state-corruption defects (`B1` corrupting `"saved"` on same-account reconnect and `B2` clobbering post-wipe `"unknown_external_outcome"`). |
| 5. Verification Mechanisms | **2 / 5** | All 11 mandatory checks and 8 offline tests pass, but suite missed 5 concrete failure/recovery defects (`B1`–`B5`) reproduced by independent adversarial probing, including bypassed `<= 1` `401` refresh and `8s` timeout budgets (Auto-FAIL #4). |
| 6. Scope Control | **5 / 5** | Strictly scoped to `calendar-client`; `npx harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | **4 / 5** | Clean V2 lifecycle and invariant `snapshotHash`; `-1` for omitting verbatim `snapshotHash`/`fileCount`/`gitHead` in `evaluation-request.md`. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable `evaluations/` artifacts, strict `harness gate` enforcement. |
| 9. Evidence Quality | **4 / 5** | **`SPECIFIC`** — all 10 file paths/line counts, 8/8 verbatim Vitest test names, and command outputs independently reproduced; `-1` only for omitting verbatim hashes/fileCount in `evaluation-request.md`. |

- **Overall Average**: **`4.11 / 5.00`** | **Minimum Score**: **`2`** (`< 3`) | **Evidence Quality**: **`4 / SPECIFIC`** | **Blocking Issues**: **`5`** | **Automatic FAIL Reasons**: **`1`** (Rubric Auto-FAIL #4)
- **Final Verdict**: **`FAIL`** — Return to Generator (`npx harness transition implementing`) to resolve `B1`–`B5` with regression tests and resubmit as `calendar-client-iter-2`.
