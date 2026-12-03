# Independent Evaluation Report — `extension-runtime` (Iteration 3)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `extension-runtime` (`Service Worker Orchestrator, Context Menu & Popup/Options UI`)
- **Run ID**: `run-20261203200728-9116f2f4`
- **Iteration**: `3` (`extension-runtime-iter-3`)
- **Evaluated At**: `2026-12-03T21:39:32.881Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:c8957da258d1763bb0ecf97c78505d6db7d295ec37fbdfed81230ccfea80e844` (`195` files — verified verbatim before and after 2 consecutive `npm run build` runs via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `416d667450c0d2c59d05c3b4e759f1de4749a1d7` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "extension-runtime"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, preserving the Iteration-2 evaluator-approved scope expansion in `.harness/runtime-state.json` for `src/calendar/write-ledger.ts`, `src/calendar/calendar-client.ts`, `tests/extension-runtime-auth-wipe.test.ts`)
- **JSON Record**: `evaluations/evaluation-record-extension-runtime-iter-3.json`
- **Verdict**: **`PASS`** (Overall Average: `4.89 / 5.00`, Minimum Score: `4` on `verificationMechanisms`, Evidence Quality: `5 / SPECIFIC`, Blocking Issues: `0`, Automatic FAIL Triggers: `0`)

> Iteration 3 resolves all three Iteration-2 blocking issues (`B1`–`B3`) cleanly within approved scope while preserving every Iteration-1 and Iteration-2 fix and all immutable prior evaluation artifacts. All 12 verification commands exit `0`, 2 consecutive `vite build` runs emit deterministic identical SHA-256 bundles with `0` warnings, `96/96` deterministic offline tests across `25` files pass (`0` failed, `0` skipped), static hygiene is spotless across `107` audited files (`max = 198` lines, `0` CR bytes, `0` `any`, `0` default exports in `src/`/`tests/`, `0` circular imports in `src/`, `100755` executable bits on `.sh`), and fresh-process adversarial probes against the packaged `dist/background/service-worker.js` confirm `B1`, `B2`, `B3`, boot reconciliation, and Context Menu guards end-to-end.

---

## 2. Independent Verification Command Matrix

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `git rev-parse HEAD` | `0` | `PASS` | Yes | `416d667450c0d2c59d05c3b4e759f1de4749a1d7`. |
| 2 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:c8957da258d1763bb0ecf97c78505d6db7d295ec37fbdfed81230ccfea80e844`, `fileCount: 195`, `gitHead: 416d667450c0d2c59d05c3b4e759f1de4749a1d7` (invariant pre/post 2x build). |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, approved B2 expansion intact. |
| 4 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "extension-runtime"`, `activePhase: "awaiting_review"`, `featureCounts: { pending: 1, pending-review: 1, failed: 0, pass: 6 }`. |
| 5 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 6 | `npm run build` (2 consecutive runs) | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed `157` modules with `0` warnings (`228ms` / `215ms`); deterministic outputs across both runs: `dist/content/content-entry.js` `133,522` bytes (SHA-256 `EFA5000194C3ECDB38F862AD36989B27C7AA62D0F0EAFBB4426C6C9FCFDC9409`), `dist/background/service-worker.js` `83,303` bytes (SHA-256 `D11DA9CD35C319CDCB3877EAD3FA585CB2EB4CF811B63B86571BE12833EA01FF`), `dist/manifest.json` `1,272` bytes (SHA-256 `9B96B57141F1B4A3BA9501E66C1784CC5A0D7C08A3B024D163C475D17E1925B4`); all Popup/Options HTML asset references resolve in `dist/`. |
| 7 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `25` test files passed, `96/96` tests passed (`0` failed, `0` skipped), including all `17` `extension-runtime` tests (`3` new tests in `tests/extension-runtime-auth-wipe.test.ts`) and `9` in `tests/initial-setup.test.ts`. |
| 8 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 9 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 10 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF endings, workflow YAML hygiene). |
| 11 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 12 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Resolution Audit of Iteration-2 Blocking Issues (`B1`–`B3`)

All three Iteration-2 blocking findings were re-tested against both unit suites and fresh Node imports of the compiled `dist/background/service-worker.js` bundle:

1. **B1 Resolved — Production `chrome.identity` Account Pinning & Minimal `identity.email` Boundary**:
   - *Code inspected*: `src/manifest-config.ts:3-8,19-21`, `src/background/service-worker.ts:82-106`, `src/calendar/oauth-client.ts:45-64`, `src/calendar/reconciler.ts:44-54,120-131`, `src/calendar/calendar-client.ts:88-105,146-153`, `docs/ARCHITECTURE.md:11,27`, `tests/initial-setup.test.ts:34`.
   - *Verified behavior*: `dist/manifest.json` includes `"identity.email"` strictly to allow `chrome.identity.getProfileUserInfo({ accountStatus: "ANY" }).id` while keeping OAuth scope strictly `https://www.googleapis.com/auth/calendar.events.owned`. Bundle scan confirmed `swHasGetProfile=true`, `swAccessesEmail=false`, `contentHasStorage=false`, `contentHasInnerHtml=false`, `contentHasEsImportExport=false`, `swHasEval=false`, `contentHasEval=false`.
   - *Packaged worker probe*: `AUTH_CONNECT` with `{ email: "secret.user@gmail.com", id: "gaia-acct-A" }` pinned `getAuthToken({ interactive: true, account: { id: "gaia-acct-A" } })`, bound `{ status: "verified", providerAccountId: "gaia-acct-A", calendarId: "primary" }`, and never wrote email into `local` or `session` storage. Subsequent `CREATE_CALENDAR_EVENT` handled 401 -> `removeCachedAuthToken("tok-stale-2")` -> pinned silent refresh `{ interactive: false, account: { id: "gaia-acct-A" } }` -> `saved: true`. Switching profile to `"gaia-acct-B"` failed closed with Template URL fallback; clearing profile ID returned `connected: false` (`identity_lookup_failed`). On SW boot reconciliation, matching profile reconciled via pinned `getAuthToken` (including 401 refresh), switched profile (`gaia-other`) abandoned `"saving"` entries (`abandoned_account_switch`) with `0` token calls, and missing profile ID failed closed (`saving` preserved, `0` token calls).
2. **B2 Resolved — Atomic `ConnectPrecondition` & `authOpSeq` Transaction Guards**:
   - *Code inspected*: `src/calendar/write-ledger.ts:9-14,81-105,112-118`, `src/calendar/calendar-client.ts:85-117`, `src/background/orchestrator.ts:105-111`.
   - *Verified behavior*: `CalendarWriteLedger.beginConnectTransaction()` captures `{ startWipeGeneration, startAuthEpochId, startAuthUpdatedAt, startAuthOpSeq }` under `L1->L2`, performs provider HTTP outside locks, and commits via `commitConnectSessionIfCurrent()` under `L1->L2->L6`. `disconnect()` calls `beginDisconnectOperation()` before `getToken()` and checks `expectedAuthOpSeq` in `rotateAuthSessionAndAbandonPending()`.
   - *Packaged worker probe*: Held an in-flight `AUTH_CONNECT` on `maxResults=1` and interrupted with `factory_reset`, `SET_CONSENT(false)`, `CLEAR_LOCAL_DATA("credentials")`, `AUTH_DISCONNECT`, and a newer `AUTH_CONNECT`. All 5 scenarios returned `CONFLICT_OR_STALE` (`ok: false`) for the stale connection and preserved the newer epoch/binding and `consent.granted` state verbatim.
3. **B3 Resolved — Direct Credentials Wipe Preserves `unknown_external_outcome` & Revokes Pinned Token**:
   - *Code inspected*: `src/background/scoped-wipe.ts:65-81,106-128`, `src/background/orchestrator.ts:140-159`.
   - *Verified behavior*: `executeScopedLocalWipe("credentials")` locks `[L1, L2, L5, L6]`, transitions `"saving"` ledger entries to `"unknown_external_outcome"` via `collectAndProtectPendingWrites(writeStore.entries, true, nowMs)` (preserving recent terminal `"saved"` entries and pruning >30d terminal entries), returns exact `unknownOutcomeWriteIds`, wipes `SETTINGS.geminiApiKey`, and `orchestrator.ts` passes pre-wipe `accountHint` to `disconnect()`.
   - *Packaged worker probe*: With `"abcde"` (`saving`) and `"fghij"` (recent `saved`), `CLEAR_LOCAL_DATA("credentials")` returned `{ ok: true, data: { scope: "credentials", newWipeGeneration: 1, unknownOutcomeWriteIds: ["abcde"] } }`, removed/revoked `token=tok-b3-pkg`, cleared `geminiApiKey`, left `"abcde"` as `"unknown_external_outcome"` and `"fghij"` as `"saved"`, and kept `consent.granted === true`.
4. **Additional Static & Functional Checks**:
   - Packaged Context Menu handler rejected `frameId: 2` and non-Zalo `pageUrl` (`pushedCount: 0, fetchCount: 0`), accepted top-frame `https://chat.zalo.me/`, redacted OTP `555666` before calling Gemini, used local ISO offset in `referenceTimeISO`, and pushed `PUSH_SUGGESTION` to `tabId: 10`.
   - Boot stale-`Extracting` reap transitioned `sug-stale` (`50s` old) to `Failed / SW_RESTARTED` while keeping `sug-fresh` (`5s` old) untouched.
   - All `107` audited repo files (`56` `src/` files) have `max = 198` lines (`tests/extension-runtime-regressions.test.ts`; `src/background/runtime-store.ts` `194`), `0` CR bytes (including root config files), `0` `any`, `0` default exports in `src/`/`tests/`, `0` circular imports in `src/`, and `100755` on all 3 `.sh` scripts.

---

## 4. Non-Blocking Notes (Carried Forward to Feature 08 `e2e-hardening`)
- **N1 (Deferred per approved scope)**: `src/background/orchestrator.ts:127,157` still broadcasts unqualified `CLEAR_SUGGESTIONS` on single-chat opt-out (`TOGGLE_CHAT_OPT_IN(enabled: false)`), causing `src/content/content-controller.ts:114` (outside `extension-runtime` scope) to clear the full active UI queue. Address in Feature 08 (`e2e-hardening`) by scoping UI invalidation to affected automatic suggestions.
- **N2 (Environment Boundary)**: Real Google Chrome unpacked MV3 loading (`dist/`) and live Gemini / Google Calendar API calls remain `NOT_RUN` in this offline environment and must be honestly verified/documented in Feature 08 (`e2e-hardening`).

---

## 5. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit` (`0` errors), 2x `vite build` (`0` warnings, deterministic SHA-256 across all emitted artifacts), `vitest` (`96/96` passed); strict TS, `0` `any`, named exports only in `src/`/`tests/`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`init.sh` 27/0, `audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **5 / 5** | `< 200` lines (`max 198`) and pure LF across all code/test/plan/doc files (`0` CR); `docs/ARCHITECTURE.md` (Rev 3.1) accurately documents `identity.email` primary ID pinning, and `evaluation-request.md` honestly marks browser/live API calls `NOT_RUN`. |
| 4. State Management | **5 / 5** | Canonical state passes `harness verify --json`; B1–B3 resolved atomically across ordered locks (`L1..L7`), `ConnectPrecondition`/`authOpSeq`/`wipeGeneration` guards, `unknown_external_outcome` preservation, and boot stale-`Extracting` reaping. |
| 5. Verification Mechanisms | **4 / 5** | All 12 CLI checks, `96/96` offline tests (including `17` across 6 `extension-runtime` suites), and packaged SW probes pass; `-1` because real Chrome unpacked MV3 execution (`test:e2e`) and live provider APIs remain `NOT_RUN` until Feature 08. |
| 6. Scope Control | **5 / 5** | Strictly scoped to `extension-runtime` + evaluator-approved B2 expansion; `npx harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | **5 / 5** | Clean V2 lifecycle and exact invariant `snapshotHash`/`fileCount`/`gitHead` binding across builds. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable Iter-1..3 `evaluations/` artifacts, strict `npx harness gate` enforcement. |
| 9. Evidence Quality | **5 / 5** | **`SPECIFIC`** — concrete file paths, verbatim test names, verbatim hashes, exact deterministic disk sizes (`133,522` / `83,303` / `1,272` bytes), and exact command outputs 100% independently reproduced. |

- **Overall Average**: **`4.89 / 5.00`** | **Minimum Score**: **`4`** (`>= 3`) | **Evidence Quality**: **`5 / SPECIFIC`** | **Blocking Issues**: **`0`** | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`PASS`** — Authorize `status = "pass"`, `verifiedBy = "evaluator"` via `npx harness gate evaluations/evaluation-record-extension-runtime-iter-3.json --json`.
