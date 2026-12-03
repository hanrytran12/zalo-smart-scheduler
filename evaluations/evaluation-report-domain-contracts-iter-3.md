# Independent Evaluation Report — `domain-contracts` (Iteration 3)

## 1. Binding & Integrity Verification
- **featureId**: `domain-contracts` (`Shared Schemas, Typed Messaging, Lifecycle FSM & Storage Repo`)
- **runId**: `run-20261203135940-2d9b4c2e`
- **iteration**: `3` (`domain-contracts-iter-3`)
- **evaluatedAt**: `2026-12-03T15:00:30.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:57db7c88c473657957c4c408977c1edc112e0208e891a74f792f31855c0ccaf7` (`138` files; verified verbatim before and after `npm run build`)
- **gitHead**: `36356f279df83bdd2f0dee23146940c5ccf71029` (verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "domain-contracts"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-domain-contracts-iter-3.md`
- **recordPath**: `evaluations/evaluation-record-domain-contracts-iter-3.json`

## 2. Verdict Summary
- **Verdict**: **PASS**
- **Rubric Average**: **4.89 / 5.00** (Min Score: **4** on `evidenceQuality`; Evidence Quality: **4 / SPECIFIC**)
- **Blocking Issues**: **0**
- **Non-Blocking Issues**: **3**
- **Automatic FAIL Triggers**: **0**

> Iteration 3 cleanly resolved both Iteration 2 blocking regressions (**B1** in `src/domain/endpoint-allowlist.ts`, **B2** in `src/domain/storage-barrier.ts`) and all three optional non-blocking hardening items (**NB1** in `src/domain/storage-locks.ts`, **NB2** in `src/domain/lifecycle.ts`, **NB3** in `src/domain/endpoint-allowlist.ts`) while preserving all prior Iteration 1 fixes and acceptance criteria. All 11 mandatory verification commands exited `0`, all 40/40 deterministic offline tests across 8 test files passed with 100% verbatim test-name reproduction, static hygiene is spotless (`over200=0`, `withCR=0`, `0` `any`, named exports only, `0` circular imports, `100755` on all 3 `.sh` scripts), and every independent adversarial probe against compiled `src/domain/` modules passed with zero defects.

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:57db7c88c473657957c4c408977c1edc112e0208e891a74f792f31855c0ccaf7`, `fileCount: 138`, `gitHead: 36356f279df83bdd2f0dee23146940c5ccf71029` (identical before and after `npm run build`) |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: domain-contracts`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 279ms; emitted origin-level `dist/manifest.json` and standalone `dist/content/content-entry.js` (0.14 kB) |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 8 test files passed, 40/40 passed, 0 failed, 0 skipped; all 40 exact test names in `evaluation-request.md` reproduced verbatim (`missingInActual: []`, `missingInReq: []`) |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Iteration 2 Fix & Adversarial Probe Verification
All probes were executed against freshly compiled `src/domain/*.js` in an isolated temporary directory outside the repository (leaving `snapshotHash` invariant).

- **Iter-2 B1 (`src/domain/endpoint-allowlist.ts`) — RESOLVED**:
  - `parseSafeHttpsUrl()` now slices `originAndPath` before the first `?` or `#` (lines 23–27) and applies `PATH_TRAVERSAL_RE = /(?:\.\.|\\|%2e|%2f|%5c)/i` strictly to `originAndPath`.
  - Independent probes confirmed:
    - Standard `URLSearchParams`-built Google Calendar Template URL (`https://calendar.google.com/calendar/render?action=TEMPLATE&text=H%E1%BB%8Dp+ng%C3%A0y+15%2F12...&location=123%2F45+L%C3%AA+L%E1%BB%A3i&dates=20261204T000000Z%2F20261204T010000Z`) passes both `isAllowedCalendarLinkUrl()` and `CalendarWriteFailureMetaSchema` via `transitionSuggestionRecord()`.
    - Zalo SPA URLs with query `%2F`, `..`, and `#` fragments (`https://chat.zalo.me/?redirect=a%2Fb&note=a..b#conv/123`) pass `isAllowedZaloPageUrl()`.
    - Path traversal and spoofing probes (`/../`, `/%2e%2e/`, `/%2E%2E/`, `\`, `%2F` in path, `%5C` in path, non-default `:8443`, `#frag` on Calendar links, `javascript:`, `data:`, `http:`, `user:pass@`, `evil.com\@calendar.google.com`, `chat.zalo.me.evil.com`, `chat.zalo.me\@evil.com`) all return `false`.
- **Iter-2 B2 (`src/domain/storage-barrier.ts`) — RESOLVED**:
  - `TrustedStorageBarrier.initialize()` captures `const pending = this.runInitialization(correlationId)` and assigns `this.inFlight = pending` only when `this.state === "initializing"` (lines 58–63).
  - Independent probe exercised a 4-stage sequence on a single barrier instance: synchronous `TypeError` throw (`calls=1`, `state="failed"`, `inFlight` not wedged) -> async rejection retry (`calls=2`, `state="failed"`) -> two concurrent deferred retries deduplicated into 1 call (`calls=3`, both resolve `{ ok: true, state: "ready" }`) -> post-ready short-circuit (`totalCalls=3`).
- **Iter-2 NB1 (`src/domain/storage-locks.ts`) — RESOLVED**:
  - Replaced plain-object indexing with `const LOCK_RANK_MAP = new Map<string, number>(Object.entries(LOCK_RANK))` in both `assertStrictlyAscendingLockOrder()` and `OrderedLockCoordinator.acquireWithFloor()`.
  - Independent probes confirmed `constructor`, `__proto__`, `toString`, `valueOf`, `hasOwnProperty`, `unknown_lock`, and duplicate locks (`[L1, L1]` and nested `L2 -> L2`) all throw `LockOrderViolationError`.
- **Iter-2 NB2 (`src/domain/lifecycle.ts`) — RESOLVED**:
  - `transitionSuggestionRecord()` enforces phase-matched failure kinds: `Extracting -> Failed` with `kind: "calendar_write"` throws `ERR_FAILURE_KIND_MISMATCH`, and `Saving -> Failed` with `kind: "extraction"` throws `ERR_FAILURE_KIND_MISMATCH`.
  - Confirmed `manual_input`, `context_menu`, and `automatic` confirmation authorization rules (`null === null` blocked for `tabId` on `automatic`/`context_menu` and `chatId` on `automatic`).
- **Iter-2 NB3 (`src/domain/endpoint-allowlist.ts`) — RESOLVED**:
  - `isAllowedCalendarLinkUrl()` invokes `assertNoSecretQueryParams(url)`, blocking case-insensitively all 5 keys in `FORBIDDEN_SECRET_QUERY_KEYS` (`key`, `api_key`, `apikey`, `access_token`, `token`).
- **Acceptance Criteria & Core Invariants Re-Verified**:
  - 3-schema separation (`ExtractionOutputSchema`, `EventDraftSchema`, `CompleteEventDraftSchema`) and `parseExtensionRequest()` returned clean failures with zero thrown exceptions across all 9 malformed/impossible ISO probes.
  - RFC 4648 Section 10 lowercase base32hex vectors (`""`, `"f"`, `"fo"`, `"foo"`, `"foob"`, `"fooba"`, `"foobar"`) all matched verbatim; canonical-UTC Event IDs (`52` chars matching `/^[a-v0-9]{5,1024}$/`) and `JSON.stringify` framing prevent delimiter collisions.
  - Concurrent `commitEventWriteIfGenerationMatches` + `revokeConsentAndWipe` linearized cleanly with `WIPE_GENERATION_MISMATCH` (`externalSideEffectMayExist: true`).
  - `createPrivacySafeLogger` stripped extra unallowlisted fields (`rawChatMessage`, `sourceSnippet`) and scrubbed `ya29.`, `ghp_`, `sk-`, `AIza`, and `Bearer` tokens.

## 5. Static Hygiene Audit
- **Files checked**: 50 non-exempt files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root instruction/state docs) plus immutable `evaluations/` LF check; 21 TypeScript modules under `src/`.
- **Invariants**: `over200 = []` (max non-exempt file: `tools/ci-verify.sh` at 196 lines; max `src/` file: `src/domain/storage-repo.ts` at 193 lines), `withCR = []` (`0` CR bytes), `anyHits = []` (`0` `any`), `defaultExports = []` (named exports only in `src/` and `tests/`), `cycles = []` (`0` circular imports), git modes `100755` on `init.sh`, `tools/audit-harness.sh`, and `tools/ci-verify.sh`.

## 6. Issues Found
- **Blocking Issues**: None (`0`).
- **Non-Blocking Findings (Optional Future Polish)**:
  1. **NB1 (Transient `evaluation-request.md` precision, lines 18–20)**: Line 20 of transient `evaluation-request.md` claimed `isAllowedCalendarLinkUrl()` rejects `code` and `client_secret` query parameters, whereas `FORBIDDEN_SECRET_QUERY_KEYS` in `src/domain/endpoint-allowlist.ts` (line 18) is `["key", "api_key", "apikey", "access_token", "token"]` (matching `assertAllowedCalendarEndpoint` exactly as requested by Iter-2 NB3; `feature_list.json` `evidence` is accurate), and lines 18–19 abbreviated `assertStrictlyAscendingLockOrder` / `transitionSuggestionRecord` as `assertLockOrder` / `transitionSuggestion`. Keep future `evaluation-request.md` descriptions verbatim against actual symbol names and implemented allowlists (and optionally add `code`/`client_secret` to `FORBIDDEN_SECRET_QUERY_KEYS` during `calendar-client` if desired).
  2. **NB2 (`docs/ARCHITECTURE.md`, line 34)**: The `src/domain/` summary line omits 4 helper sub-modules (`draft-normalizer.ts`, `storage-adapter.ts`, `retention.ts`, `storage-wipe.ts`) that are accurately listed in `plans/domain-contracts.md`; optional documentation alignment in a later feature.
  3. **NB3 (`src/domain/lifecycle.ts`, line 182)**: `assertConfirmationAuthorized()` skips checking `ctx.tabId === null` when `record.origin === "manual_input"`. Safe because SW derives `origin` authoritatively from `!sender.tab`, but rejecting `record.origin === "manual_input" && ctx.tabId !== null` is low-cost defense-in-depth for `extension-runtime`.

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (0 warnings, standalone `dist/content/content-entry.js`), and 40/40 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports, `< 200` lines, pure LF. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | Concise (`< 200` lines, pure LF), honest Rev 3.1 `ARCHITECTURE.md` and `RELIABILITY.md` plus accurate `plans/domain-contracts.md` (minor optional helper-module listing note in NB2). |
| 4. State Management | 5 | Canonical Harness state (`.harness/runtime-state.json`, `feature_list.json`) and `loop-state.md` pass `harness verify --json`; domain storage schemas, RMW locks, retention, and `wipeGeneration` guarantees hold under concurrent probes. |
| 5. Verification Mechanisms | 5 | All mandatory scripts and 40/40 deterministic offline tests pass, including targeted regressions for every Iter-1 and Iter-2 finding (`URLSearchParams` Template URLs, sync `setAccessLevel` throw recovery, prototype-key lock rejection, phase-matched failure kinds, Calendar link secret query rejection), and all independent adversarial probes passed. |
| 6. Scope Control | 5 | Strictly scoped to `domain-contracts`; `harness scope-check --json` reports `inScope: true`, `violations: []`, `approvedExpansions: []`. |
| 7. Session Lifecycle | 5 | Clean bounded retry lifecycle (iteration 3 of 3) with invariant bound `snapshotHash` (`sha256:57db7c88c473657957c4c408977c1edc112e0208e891a74f792f31855c0ccaf7`) before and after build. |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation respected, immutable `iter-1` and `iter-2` artifacts preserved untouched, verdict applied strictly via `npx harness gate`. |
| 9. Evidence Quality | 4 | Canonical `feature_list.json` evidence, all 11 commands, all 40 exact test names, verbatim hashes, hygiene metrics, and honest `NOT_RUN` Chrome disclosure reproduced 100%; deducted 1 point for transient `evaluation-request.md` prose inaccuracies on NB3 query keys (`code`/`client_secret`) and two abbreviated function names (`SPECIFIC`). |

## 8. Next Action
- Evaluator applies `PASS` verdict via `npx harness gate evaluations/evaluation-record-domain-contracts-iter-3.json --json`, records concise `evaluatorNotes` in `feature_list.json`, updates `loop-state.md`, and confirms `npx harness verify --json` passes.
- Generator then executes Step 9 clean-state handoff (`progress.md`, `session-handoff.md`, `quality-document.md`, `clean-state-checklist.md`, remove transient `evaluation-request.md`, `npx harness events --archive --json`, `npx harness context --persist --json`, and clean commit).
