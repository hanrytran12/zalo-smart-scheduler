# Independent Evaluation Report — `calendar-client` (Iteration 2)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `calendar-client` (`Account-Scoped Idempotent Google Calendar Client & Fallback`)
- **Run ID**: `run-20261203182929-bd660d3d`
- **Iteration**: `2` (`calendar-client-iter-2`)
- **Evaluated At**: `2026-12-03T19:14:00.000Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:ff8e207b53029eb22c8f9332c5afd85e58419aee7d35c895a26548b7263e8b41` (`169` files — verified verbatim before and after `npm run build` via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, `feature_list.json`, and `.harness/runtime-state.json`)
- **Bound `gitHead`**: `14c234465f8d30fad85dffdd2f26a15c30ea2489` (verified verbatim via `git rev-parse HEAD`)
- **Prior Immutable Artifacts Preserved**: `evaluations/evaluation-report-calendar-client-iter-1.md` (`22395` bytes, `0` CR) and `evaluations/evaluation-record-calendar-client-iter-1.json` (`6490` bytes, `0` CR) remain intact and untouched.
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "calendar-client"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `approvedExpansions: []` across 20 checked files).
- **JSON Record**: `evaluations/evaluation-record-calendar-client-iter-2.json`
- **Verdict**: **`PASS`** (Overall Average: `4.89 / 5.00`, Minimum Score: `4` on `stateManagement`, Evidence Quality: `5 / SPECIFIC`, Blocking Issues: `0`, Non-Blocking Notes: `3`, Automatic FAIL Triggers: `0`)

> All 11 mandatory CLI checks pass (`exit 0`), all 68 offline tests across 16 files (including all 12/12 verbatim `calendar-client` tests) pass, static hygiene is spotless (`over200=0`, `crFiles=0`, `0` `any`, named exports only, `0` circular imports, `100755` executable bits), and all 5 Iteration-1 blocking issues (`B1`–`B5`) plus all 4 non-blocking polish items (`NB1`–`NB4`) were independently verified as resolved via deep code review and 8 compiled adversarial probes in an isolated scratch workspace.

---

## 2. Independent Verification Command Matrix

All 11 verification commands were executed freshly on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:ff8e207b53029eb22c8f9332c5afd85e58419aee7d35c895a26548b7263e8b41`, `fileCount: 169`, `gitHead: 14c234465f8d30fad85dffdd2f26a15c30ea2489` (invariant pre/post build). |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "calendar-client"`, `activePhase: "awaiting_review"`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 20 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed 20 modules in `221ms` with `0` warnings. |
| 6 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `16` test files passed, `68` passed / `0` failed / `0` skipped; verbose run reproduced all `12/12` `calendar-client` test names in `evaluation-request.md` verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Static Hygiene & Code Inspection

Independently inspected all 8 source files under `src/calendar/`, all 3 test files under `tests/calendar-client-*.test.ts`, `plans/calendar-client.md`, `evaluation-request.md`, `loop-state.md`, and interacting `src/domain/` contracts (`account-binding.ts`, `storage-wipe.ts`, `retention.ts`, `endpoint-allowlist.ts`, `storage-schemas.ts`, `lifecycle.ts`):

- **Line counts (strict `< 200` lines; `85` scanned code/test/script/doc files, `over200 = []`, `crFiles = []`)**:
  - `src/calendar/template-url.ts`: `31` lines (`0` CR)
  - `src/calendar/oauth-client.ts`: `105` lines (`0` CR)
  - `src/calendar/account-resolver.ts`: `118` lines (`0` CR)
  - `src/calendar/event-matcher.ts`: `83` lines (`0` CR)
  - `src/calendar/calendar-http.ts`: `155` lines (`0` CR)
  - `src/calendar/write-ledger.ts`: `186` lines (`0` CR)
  - `src/calendar/reconciler.ts`: `187` lines (`0` CR)
  - `src/calendar/calendar-client.ts`: `184` lines (`0` CR)
  - `tests/calendar-client-auth-and-fallback.test.ts`: `177` lines (`0` CR)
  - `tests/calendar-client-idempotency.test.ts`: `190` lines (`0` CR)
  - `tests/calendar-client-edge-cases.test.ts`: `173` lines (`0` CR)
  - `plans/calendar-client.md`: `27` lines (`0` CR)
  - `evaluation-request.md`: `40` lines (`0` CR)
  - `loop-state.md`: `23` lines (`0` CR)
- **Strict TS & Module Graph**: `0` `any`, `0` default exports (named exports only), `0` circular imports across all `41` `src/` TS/TSX modules; `.sh` executable bits confirmed `100755` (`init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`).
- **Lock Ordering Audit (`src/calendar/write-ledger.ts`)**: All lock acquisitions strictly ascend (`L1 -> L2`, `L1 -> L6`, `L1 -> L2 -> L6`, `L2 -> L6`, `L6`) with zero outbound `fetch()` calls inside locks.

---

## 4. Independent Adversarial Verification (Iter-1 B1–B5, NB1–NB4 & Acceptance Criteria)

Bundled the real `src/calendar/*.ts` and `src/domain/*.ts` modules via `rolldown` into an isolated scratch bundle outside the repository and executed 8 adversarial probes (`8/8 PASS`):

1. **Probe 1 (`B1` — Same-Account Disconnect/Reconnect + Cross-Account Isolation)**:
   - **1A**: Saved `E1` under `acct-A`/`epoch-A1` -> `disconnect("epoch-disc")` -> `connect("epoch-A2")` -> retrying `E1` returns `{ ok: true, deduplicated: true }` with `0` HTTP calls and preserves `zss_event_writes_v1[E1].state === "saved"` untouched.
   - **1B**: Dropped `E2` -> `disconnect` (`abandoned_account_switch`) -> reconnect same `acct-A`/`epoch-A2` -> explicit retry succeeds via `POST -> 409 -> GET /events/{id}` intent verification (`ok: true, reconciled: true`, ledger `"saved"`).
   - **1C**: Confirmed `acct-B` produces a distinct deterministic Event ID and tampering a foreign `acct-A` `"saved"` entry at `acct-B`'s ID fails closed with `ACCOUNT_SWITCHED` without mutating `acct-A`'s record.
2. **Probe 2 (`B2` — Post-Wipe `unknown_external_outcome` Preservation)**:
   - **2A**: `executeSafeRevokeAndWipe()` mid-flight during `POST -> 409` halts immediately (`0` post-wipe `GET` calls) and preserves `state === "unknown_external_outcome"`.
   - **2B**: `executeSafeRevokeAndWipe()` mid-batch during `reconcilePendingWrites()` halts entry 2 (`batchGets: 1`, `skippedUnverifiedOrAuth: 1`) and preserves `"unknown_external_outcome"` on all entries.
   - **2C**: Direct `markSavingEntryAbandonedIfMatches()` returns `false` on mismatched `wipeGeneration` or non-`"saving"` state.
3. **Probe 3 (`B3` — Strict `<= 1` Silent `401` Refresh Budget Across All Paths)**:
   - **3A**: `resumedFromSaving` `GET 401` -> single refresh -> `GET 404` -> `POST 401` uses refreshed token immediately and halts without a 2nd refresh (`removed: ["tok-stale"]`, `calls: [GET stale, GET fresh-2, POST fresh-2]`).
   - **3B**: Fresh `POST 401` -> single refresh -> `POST 409` -> `GET 401` reuses refreshed token and halts without a 2nd refresh (`removed: ["tok-stale"]`).
   - **3C**: Multi-entry `reconcilePendingWrites()` shares `TokenRefreshState`: refreshes once on entry 0, reuses refreshed token on entry 1, and stops on entry 2 `401` without a 2nd refresh (`removed: ["tok-stale"]`).
4. **Probe 4 (`B4` — Documented `8s` Timeout Cap & `NaN`/`Infinity` Clamping)**:
   - Verified `DEFAULT_CALENDAR_TIMEOUT_MS === 8_000`, `MAX_CALENDAR_TIMEOUT_MS === 8_000`, `MIN_CALENDAR_TIMEOUT_MS === 50`, and spied on live `globalThis.setTimeout` across `connect()`, `createEventIdempotent()`, and `disconnect()` confirming `undefined`, `NaN`, and `999_999` all schedule exact `8_000ms` timers and `10` clamps to `50ms`.
5. **Probe 5 (`B5` — Fail-Closed `TrustedStorageBarrier` Before OAuth or HTTP)**:
   - Rejecting barrier fails closed across `connect()`, `disconnect()`, `createEventIdempotent()` (`STORAGE_ISOLATION_UNAVAILABLE`, `not_dispatched`, valid UTC Template URL), and `reconcilePendingWrites()` (`barrierUnavailable: true`) with `0` `getAuthToken`, `0` `removeCachedAuthToken`, and `0` `fetch` calls.
6. **Probe 6 (`NB2` & `NB3` Verification)**:
   - Fresh `POST 403` cleans up `attemptCount === 1` `"saving"` entry cleanly; whitespace-only `location` omitted from `POST` JSON; `"CANCELLED"` / `"Cancelled"` / `"cancelled"` all map to `EVENT_PREVIOUSLY_CANCELLED`; mid-GET epoch switch in `reconcilePendingWrites()` increments `abandonedAccountSwitch` (`1`), not `readyForRetry` (`0`); `200`-char `identityProbe` ID fails closed as `unverified` without throwing `ZodError`.
7. **Probe 7 (Security & Timezone Equivalence)**:
   - Stripped malicious `javascript:alert(1)` `htmlLink` to `null`; verified secret OAuth token (`ya29.super_secret+a/b=c&d`) never appears in any URL and is form-encoded solely in `POST /revoke` body (`redirect: "error"`); confirmed identical UTC Template URL across `+07:00`, `Z`, and `-05:00` with query-injection title safely encoded; rejected `../evil` and non-base32hex `wxyz999` Event IDs before `fetch`.
8. **Probe 8 (Mid-Batch `disconnect()` Halt)**:
   - Calling `client.disconnect()` during entry 0 `GET` inside `reconcilePendingWrites()` halts entry 1 (`getCount: 1`), rejects stale commit (`readyForRetry: 0`, `abandonedAccountSwitch: 1`, `skippedUnverifiedOrAuth: 1`), and leaves both entries `abandoned_account_switch`.

---

## 5. Issues Summary

### Blocking Issues
- None (`0`).

### Non-Blocking Notes (Optional Polish / `extension-runtime` Integration)
- **NB1 (`src/calendar/write-ledger.ts:143-153`, `src/calendar/reconciler.ts:166`)**: Observed in Probe 7 that if SW-boot `reconcilePendingWrites()` runs concurrently with a user `createEventIdempotent()` retry on the exact same previously-dropped `calendarEventId` and the reconciler's `GET 404` commits *after* the user's `POST 200` already committed `"saved"`, `commitOutcomeIfEpochAndGenerationMatch()` overwrites `"saved"` back to `"unknown_external_outcome"` (no duplicate Calendar event can occur because 409 reconciles back to `"saved"`, and the suggestion record already holds `Saved` + `htmlLink`). In `extension-runtime`, either await boot reconciliation before processing confirmation clicks or guard `commitOutcomeIfEpochAndGenerationMatch()` against regressing an already-`"saved"` entry.
- **NB2 (`src/calendar/calendar-client.ts:119-122`)**: The `"saved"` fast-path `readEntry()` validates against `snapshot.session` captured at line 89 rather than re-reading live auth under lock; benign (zero HTTP calls or writes), though a disconnect occurring in the microsecond window between lines 89 and 119 returns `deduplicated: true` instead of `ACCOUNT_SWITCHED`.
- **NB3 (`src/calendar/account-resolver.ts:85-99`)**: `identityProbe.resolveVerifiedAccountId()` executes after the `GET /events?maxResults=1` timer clears and receives only caller `input.signal`; any future network-backed `AccountIdentityProbe` in `extension-runtime` should enforce the `8s` timeout budget internally.

---

## 6. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit`, `vite build` (`0` warnings), `vitest` (`68/68`) exit `0`; strict TS, named exports only, `0` `any`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0, `harness verify` valid). |
| 3. Documentation Quality | **5 / 5** | Concise `< 200`-line plan/docs/sources with pure LF, zero contradictions (`8s` timeout matches `PRODUCT.md`/`RELIABILITY.md`), verbatim hashes in `evaluation-request.md`. |
| 4. State Management | **4 / 5** | Canonical Harness state valid and Iter-1 `B1`/`B2` ledger corruption bugs fully fixed under ascending locks; `-1` for minor concurrent boot-reconcile vs. user-save `"saved"` regression edge case (`NB1`). |
| 5. Verification Mechanisms | **5 / 5** | All 11 mandatory checks pass, 12 deterministic offline tests cover B1–B5 regressions and core acceptance criteria, and all 8 independent compiled adversarial probes passed. |
| 6. Scope Control | **5 / 5** | Strictly scoped to `calendar-client`; `npx harness scope-check --json` reports `inScope: true`, `violations: []` across 20 files. |
| 7. Session Lifecycle | **5 / 5** | Clean bounded V2 retry lifecycle (`iter 1 -> iter 2`), invariant `snapshotHash` pre/post build, zero temp artifacts in repo. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, preserved immutable Iter-1 artifacts, bound Iter-2 report/record applied strictly via `npx harness gate`. |
| 9. Evidence Quality | **5 / 5** | **`SPECIFIC`** — every file path, exact line count, all 12/12 verbatim Vitest test names, verbatim `snapshotHash`/`fileCount`/`gitHead`, and all command outcomes 100% independently reproduced. |

- **Overall Average**: **`4.89 / 5.00`** (`>= 4.0`) | **Minimum Score**: **`4`** (`>= 3`) | **Evidence Quality**: **`5 / SPECIFIC`** (`>= 4`) | **Blocking Issues**: **`0`** | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`PASS`** — Authorize `status = "pass"` via `npx harness gate evaluations/evaluation-record-calendar-client-iter-2.json --json`.
