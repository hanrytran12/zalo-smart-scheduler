# Independent Evaluation Report — `domain-contracts` (Iteration 2)

## 1. Binding & Integrity Verification
- **featureId**: `domain-contracts` (`Shared Schemas, Typed Messaging, Lifecycle FSM & Storage Repo`)
- **runId**: `run-20261203135940-2d9b4c2e`
- **iteration**: `2` (`domain-contracts-iter-2`)
- **evaluatedAt**: `2026-12-03T14:41:35.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:98f797c32fca0ca2950493c95446cce99798289e26e18eeebf4112d8ad993d5e` (`138` files; verified verbatim before and after build)
- **gitHead**: `36356f279df83bdd2f0dee23146940c5ccf71029` (verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "domain-contracts"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-domain-contracts-iter-2.md`
- **recordPath**: `evaluations/evaluation-record-domain-contracts-iter-2.json`

## 2. Verdict Summary
- **Verdict**: **FAIL**
- **Rubric Average**: **4.78 / 5.00** (Min Score: **3** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **2** (both concrete regressions introduced by Iteration 2 fixes)
- **Non-Blocking Issues**: **3**
- **Automatic FAIL Triggers**: **0** (FAIL is enforced strictly by the 2 unresolved blocking defects; per rubric rules, a high average score never overrides blocking defects)

> Iteration 2 cleanly resolved Iter-1 **B1** (Zod v4 `.safeParse()` / `parseExtensionRequest()` no longer throws on malformed ISO inputs), **B3** (`DomainStorageRepository` validates inputs via Zod before writing and enforces `TrustedStorageBarrier` on `commitEventWriteIfGenerationMatches`), **B4** (non-retryable `Failed` retries and `null === null` confirmation bypasses fail closed), and **NB2/NB3/NB5**. All 11 mandatory CLI checks exit `0`, all 39 exact test names match verbatim, and static hygiene is spotless (`over200=0`, `withCR=0`, `0` `any`, named exports only, `0` cycles). However, independent adversarial probing of the Iteration 2 changes uncovered **2 concrete blocking regressions** in the newly modified `src/domain/endpoint-allowlist.ts` and `src/domain/storage-barrier.ts` that must be fixed before freezing `domain-contracts` for downstream features.

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:98f797c32fca0ca2950493c95446cce99798289e26e18eeebf4112d8ad993d5e`, `fileCount: 138`, `gitHead: 36356f279df83bdd2f0dee23146940c5ccf71029` (identical before and after `npm run build`) |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: domain-contracts`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 230ms; emitted origin-level `dist/manifest.json` and standalone `dist/content/content-entry.js` (0.14 kB) |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 8 test files passed, 39/39 passed, 0 failed, 0 skipped; all 39 exact test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Prior Iteration (`domain-contracts-iter-1`) Fix Verification
- **Iter-1 B1 (`src/domain/schemas.ts`, `src/domain/messages.ts`) — RESOLVED**: Independent probe tested 9 malformed/impossible/non-string ISO payloads (`NOT_AN_ISO`, `2026-02-29T09:00:00+07:00`, missing offset, out-of-range offsets `+14:30`/`-12:30`, year `0050`, empty string, numbers, objects) plus `NaN` confidence against `ExtractionOutputSchema.safeParse()`, `EventDraftSchema.safeParse()`, `CompleteEventDraftSchema.safeParse()`, and `parseExtensionRequest()`; all returned clean failure results with zero thrown errors.
- **Iter-1 B2 (`src/domain/endpoint-allowlist.ts`, `src/domain/lifecycle.ts`, `src/domain/storage-schemas.ts`) — PARTIALLY RESOLVED (INTRODUCED NEW B1)**: Unsafe schemes (`javascript:`, `data:`, `vbscript:`, `http:`), embedded credentials, path traversal, and non-Google Calendar origins are now cleanly rejected; however, `parseSafeHttpsUrl` over-applies `ENCODED_TRAVERSAL_RE` to query/fragment segments, breaking valid `URLSearchParams`-built Google Calendar Template URLs (see Blocking Issue B1 below).
- **Iter-1 B3 (`src/domain/storage-repo.ts`) — RESOLVED**: `commitSuggestionIfGenerationMatches`, `commitEventWriteIfGenerationMatches`, and `recordMessageDedupe` now parse inputs through `SuggestionRecordSchema`, `EventWriteEntrySchema`, and `MessageDedupeEntrySchema` prior to storage mutation, rejecting extra fields (`rawChatBody`), invalid IDs, unsafe links, and empty/whitespace-only fingerprints without poisoning subsequent reads.
- **Iter-1 B4 (`src/domain/lifecycle.ts`) — RESOLVED**: Non-retryable `Failed` records (`retryable: false`) fail closed with `ERR_NON_RETRYABLE_FAILURE` on retry transitions and `ERR_CONFIRMATION_STATE_INVALID` on confirmation while remaining dismissible; `assertConfirmationAuthorized` rejects `null === null` `tabId` on `automatic`/`context_menu` and `null === null` `chatId` on `automatic` while allowing valid `context_menu` (`chatId: null`, non-null `tabId`) and `manual_input` (`tabId: null`, `chatId: null`).
- **Iter-1 NB2, NB3, NB4, NB5 — RESOLVED**: `JSON.stringify` framing eliminates Event ID & fingerprint pipe-delimiter collisions; `commitEventWriteIfGenerationMatches` awaits `barrier.ensureReady()`; unknown lock names throw `LockOrderViolationError` (minor prototype-key hardening noted in NB1 below); `ExtractAutomaticRequestSchema` enforces single-chat and `<= 1,500` combined chars; `SuggestionRecordSchema` uses `CALENDAR_EVENT_ID_RE` and `Extracting -> Suggested` requires non-null `draft`; `plans/domain-contracts.md` accurately lists 8 test files.
- **Iter-1 NB6 (`src/domain/storage-barrier.ts`) — REGRESSED (INTRODUCED NEW B2)**: Moving `this.inFlight = null` into `runInitialization`'s `finally` causes a permanent wedge if `setAccessLevel()` throws synchronously (see Blocking Issue B2 below).

## 5. Static Hygiene Audit
- **Files checked**: 47 non-exempt files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root instruction/state docs); 21 TypeScript modules under `src/`.
- **Invariants**: `over200 = []` (max: `tools/ci-verify.sh` at 196 lines; max `src/` file: `src/domain/storage-repo.ts` at 193 lines), `withCR = []` (`0` CR bytes), `anyHits = []` (`0` `any`), `defaultExports = []` (named exports only), `cycles = []` (`0` circular imports), `.sh` index modes `100755` on all 3 scripts.

## 6. Blocking Issues (Must Fix Before PASS)

### B1. `isAllowedCalendarLinkUrl` (via `parseSafeHttpsUrl`) rejects standard `URLSearchParams`-built Google Calendar Template URLs and `%2F`/`..` inside query strings
- **Location**: `src/domain/endpoint-allowlist.ts` (lines 17, 20-23, 86-105), wired into `src/domain/lifecycle.ts` (lines 6-8, 48, 73) and `src/domain/storage-schemas.ts` (lines 101-104).
- **Independent Reproduction**:
  1. Standard Google Calendar Template URL constructed with `URLSearchParams` (`dates` requires `<start>/<end>`):
     ```ts
     const u = new URL("https://calendar.google.com/calendar/render");
     u.searchParams.set("action", "TEMPLATE");
     u.searchParams.set("text", "Họp nhóm");
     u.searchParams.set("dates", "20261204T000000Z/20261204T010000Z");
     // u.toString() === "https://calendar.google.com/calendar/render?action=TEMPLATE&text=H%E1%BB%8Dp+nh%C3%B3m&dates=20261204T000000Z%2F20261204T010000Z"
     isAllowedCalendarLinkUrl(u.toString()); // => FALSE
     ```
  2. Standard Calendar Template URL with a Vietnamese date or address slash in `text`/`location` (e.g., `"Họp ngày 15/12"`, `"123/45 Lê Lợi"`) or ellipsis `"..."` in `details`:
     ```ts
     CalendarWriteFailureMetaSchema.safeParse({
       kind: "calendar_write",
       code: "AUTH_REQUIRED",
       retryable: true,
       writeOutcome: "not_dispatched",
       calendarEventId: null,
       fallbackTemplateUrl: "https://calendar.google.com/calendar/render?action=TEMPLATE&text=H%E1%BB%8Dp+ng%C3%A0y+15%2F12&dates=20261215T000000Z%2F20261215T010000Z",
       failedAt: 2000
     }).success; // => FALSE
     ```
  3. Same defect affects `isAllowedZaloPageUrl("https://chat.zalo.me/?redirect=a%2Fb")` -> `FALSE`.
- **Root Cause**: `parseSafeHttpsUrl` tests `ENCODED_TRAVERSAL_RE = /(?:\.\.|\\|%2e|%2f|%5c)/i` against the entire `rawUrl` including `?query` and `#fragment`. `URLSearchParams` and `encodeURIComponent` always percent-encode `/` into `%2F`, and user text routinely contains `/` (Vietnamese dates `15/12`, street numbers `123/45`) or `..` (`...`).
- **Impact**: Breaks the core V1 Google Calendar Template URL fallback contract (`CalendarWriteFailureMetaSchema.fallbackTemplateUrl`) for downstream `calendar-client` and `extension-runtime`, causing valid fallback transitions to throw `ZodError`.
- **Required Fix**: Slice `rawUrl` at the first `?` or `#` (`const boundaryIdx = rawUrl.search(/[?#]/); const originAndPath = boundaryIdx === -1 ? rawUrl : rawUrl.slice(0, boundaryIdx);`) and run `ENCODED_TRAVERSAL_RE.test(originAndPath)` strictly on the scheme/authority/pathname portion (blocking `..`, `\`, `%2e`, `%2f`, `%5c` in origin/path before WHATWG `URL` normalization while allowing encoded `%2F` and `..` inside query/fragment values). Add unit tests verifying both standard `URLSearchParams`-constructed Google Calendar Template URLs (including Vietnamese `15/12` titles and `dates=...%2F...`) and path-traversal rejections (`/../`, `/%2e%2e/`, `\` in path).

### B2. `TrustedStorageBarrier.initialize()` permanently wedges in failed state if `setAccessLevel()` throws synchronously
- **Location**: `src/domain/storage-barrier.ts` (lines 49-60, 69-91).
- **Independent Reproduction**:
  ```ts
  let calls = 0;
  let throwSync = true;
  const syncThrowingStorage = {
    setAccessLevel() {
      calls += 1;
      if (throwSync) throw new TypeError("setAccessLevel synchronous error");
      return Promise.resolve();
    }
  };
  const barrier = new TrustedStorageBarrier(syncThrowingStorage);
  await barrier.initialize("boot-1");  // => { ok: false, state: "failed", errorCode: "STORAGE_ISOLATION_UNAVAILABLE" }, calls === 1
  throwSync = false;
  await barrier.initialize("retry-1"); // => { ok: false, state: "failed", errorCode: "STORAGE_ISOLATION_UNAVAILABLE" }, calls === 1 (STUCK FOREVER)
  ```
- **Root Cause**: When `this.localStorageArea.setAccessLevel(...)` throws synchronously (before returning a Promise, e.g., transient API error or missing method), `runInitialization()` executes `catch` and `finally { this.inFlight = null; }` synchronously *before* returning its resolved failure Promise to line 58 (`this.inFlight = this.runInitialization(correlationId)`). Line 58 then overwrites `this.inFlight` with the already-settled failed Promise, so every subsequent `initialize()` / `ensureReady()` call hits `if (this.inFlight !== null) return this.inFlight;` and can never retry.
- **Impact**: Breaks retry recovery of the P0 `TRUSTED_CONTEXTS` storage barrier (Acceptance Criterion 6 in `plans/domain-contracts.md`), permanently locking out credential storage on any synchronous `setAccessLevel` error.
- **Required Fix**: Store `const pending = this.runInitialization(correlationId);` and only assign `if (this.state === "initializing") { this.inFlight = pending; }` (and guard `if (this.inFlight === pending) { this.inFlight = null; }` or `await Promise.resolve()` before calling `setAccessLevel`), then add a unit test verifying retry recovery after a synchronous `setAccessLevel()` throw alongside concurrent deduplication.

## 7. Non-Blocking Hardening Findings (Optional Polish for Iteration 3)
1. **NB1 (`src/domain/storage-locks.ts`, lines 44 & 85)**: Use `Object.prototype.hasOwnProperty.call(LOCK_RANK, lock)` (or `Object.hasOwn(LOCK_RANK, lock)`) before indexing `LOCK_RANK[lock]` so JavaScript prototype keys like `"toString"` or `"constructor"` do not resolve to inherited functions and bypass `rank <= prevRank`.
2. **NB2 (`src/domain/lifecycle.ts`, lines 132-134)**: In `transitionSuggestionRecord`, enforce phase-matched failure kinds (`Extracting -> Failed` requires `patch.failure.kind === "extraction"`; `Saving -> Failed` requires `patch.failure.kind === "calendar_write"`).
3. **NB3 (`src/domain/endpoint-allowlist.ts`, lines 95-105)**: Also check `FORBIDDEN_SECRET_QUERY_KEYS` inside `isAllowedCalendarLinkUrl` (matching `assertAllowedCalendarEndpoint`) so leaked credential query parameters cannot enter `htmlLink` or `fallbackTemplateUrl`.

## 8. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (0 warnings), and 39/39 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports, `< 200` lines, pure LF. Iter-1 B1 `.safeParse()` crashes resolved. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | Concise (`< 200` lines, pure LF), accurate Rev 3.1 architecture & reliability docs; `plans/domain-contracts.md` accurately lists 8 test files and all 28 planned files. |
| 4. State Management | 5 | Canonical Harness state and `loop-state.md` pass `harness verify --json`; Iter-1 B3 repository validation and B4 FSM/confirmation fail-closed fixes hold cleanly. |
| 5. Verification Mechanisms | 3 | Mandatory checks pass and Iter-1 B1/B3/B4 regression tests are solid, but Iteration 2's own new fixes in `endpoint-allowlist.ts` and `storage-barrier.ts` lacked edge-case tests for `URLSearchParams`-encoded Calendar Template URLs (`%2F`) and synchronous `setAccessLevel()` throw recovery, allowing 2 regressions (B1, B2) through. |
| 6. Scope Control | 5 | Strictly scoped to `domain-contracts`; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean `retrying -> implementing -> self_verifying -> checkpointed -> awaiting_review` lifecycle with invariant bound `snapshotHash` (`sha256:98f797c32fca0ca2950493c95446cce99798289e26e18eeebf4112d8ad993d5e`). |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation respected, immutable iter-1 artifacts untouched, sanitized handoff packet followed strictly. |
| 9. Evidence Quality | 5 | Concrete file paths, all 39 exact test names reproduced verbatim, exact hashes and command outputs verified 100%, honest `NOT_RUN` Chrome runtime disclosure (`SPECIFIC`). |

## 9. Next Action
- Generator runs `npx harness transition implementing --json` (Iteration 3 of 3 budget), fixes blocking regressions **B1** (`src/domain/endpoint-allowlist.ts`) and **B2** (`src/domain/storage-barrier.ts`) plus optional **NB1–NB3**, adds targeted regression tests for `URLSearchParams` Calendar Template URLs and synchronous `setAccessLevel()` throw recovery, re-runs all mandatory checks, submits Iteration 3 (`domain-contracts-iter-3`), and spawns a fresh-context independent Evaluator.
