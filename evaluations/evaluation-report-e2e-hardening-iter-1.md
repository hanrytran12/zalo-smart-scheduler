# Independent Evaluation Report — `e2e-hardening` (Iteration 1)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `e2e-hardening` (`Fixture Integration Tests, MV3 Security Audit & Golden Eval`)
- **Run ID**: `run-20261203214248-843f01de`
- **Iteration**: `1` (`e2e-hardening-iter-1`)
- **Evaluated At**: `2026-12-03T22:06:57.023Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:355174bc87510aaf59b40649526b6faf0adc81c6a4b0e5cef10c048fe30a7d96` (`203` files — verified verbatim before and after 2 consecutive `npm run build` runs via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `87649cc8283fa93cf6550f11635b3869379ac024` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "e2e-hardening"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `19` checked paths)
- **JSON Record**: `evaluations/evaluation-record-e2e-hardening-iter-1.json`
- **Verdict**: **`FAIL`** (Overall Average: `4.33 / 5.00`, Minimum Score: `2` on `documentationQuality` (`< 3`), Evidence Quality: `4 / SPECIFIC`, Blocking Issues: `2`, Non-Blocking Issues: `1`, Automatic FAIL Triggers: `0`)

> All build, type-check, harness, `102/102` Vitest tests, carried-forward `N1` scoped `CLEAR_SUGGESTIONS`, MV3 bundle security isolation, and 40-case offline golden evaluation checks passed cleanly. However, **Iteration 1 fails** on two blocking deliverables: (`B1`) `README.md:27` documents `node --import tsx src/eval/live-eval-cli.ts`, which fails immediately with `ERR_MODULE_NOT_FOUND` because `tsx` is not declared in `package.json` (and Node 22 `--experimental-strip-types` also fails on `.js` ESM specifiers), leaving `src/eval/live-eval-cli.ts` unrunnable from the CLI; and (`B2`) `tests/e2e-hardening-integration.test.ts` omits `OptionsApp` end-to-end wiring, scroll-up suppression, `SuggestionCardController` Shadow DOM card save flow, `parseContentPushMessage` push validation, and the `chat-header-title` selector explicitly listed in `plans/e2e-hardening.md` AC 1.

---

## 2. Independent Verification Command Matrix

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `git rev-parse HEAD` | `0` | `PASS` | Yes | `87649cc8283fa93cf6550f11635b3869379ac024`. |
| 2 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:355174bc87510aaf59b40649526b6faf0adc81c6a4b0e5cef10c048fe30a7d96`, `fileCount: 203`, `gitHead: 87649cc8283fa93cf6550f11635b3869379ac024` (invariant pre/post 2x build). |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `19` checked files. |
| 4 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "e2e-hardening"`, `activePhase: "awaiting_review"`, `featureCounts: { pending: 0, pending-review: 1, failed: 0, pass: 7 }`. |
| 5 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors. |
| 6 | `npm run build` (2 consecutive runs) | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed `157` modules with `0` warnings (`242ms` / `263ms`); identical SHA-256 across all `9` emitted files: `dist/content/content-entry.js` `133,752` B (`85d7eba3a0cbb89695dd21caa2fa11674db5e00548dedbeefed5c6014d46d17b`), `dist/background/service-worker.js` `83,319` B (`9c8b2e16fedcde4d487fb13ceab3a450053f581bfa1a2b41298adab3154b085f`), `dist/manifest.json` `1,272` B (`9b96b57141f1b4a3ba9501e66c1784cc5a0d7c08a3b024d163c475d17e1925b4`). |
| 7 | `npx vitest run --reporter=verbose` | `0` | `PASS` | Yes | Vitest v5.1.2: `28` test files passed, `102/102` tests passed (`0` failed, `0` skipped, `15.25s`), including all `6` new `tests/e2e-hardening-*.test.ts` tests. |
| 8 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 | Failed: 0 | Skipped: 1 (optional lint) | N/A: 0`. |
| 9 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 | Failed: 0` (all 6 subsystems verified). |
| 10 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 | Failed: 0`. |
| 11 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 | Failed: 0`. |
| 12 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |
| 13 | `node --import tsx src/eval/live-eval-cli.ts` | `1` | `FAIL` | No | Documented CLI command in `README.md:27` crashes immediately with `ERR_MODULE_NOT_FOUND: Cannot find package 'tsx'` (`node --experimental-strip-types` also exits `1` on `../llm/gemini-extractor.js`). |

---

## 3. Verified Strengths (Carried-Forward `N1`, MV3 Audit, Golden Eval, Hygiene)

1. **Carried-Forward `N1` Scoped `CLEAR_SUGGESTIONS` Verified Across Compiled Bundles**:
   - Inspected `src/background/orchestrator.ts:127`, `src/content/content-entry.ts:24-27`, `src/content/content-controller.ts:115-123`, `src/content/suggestion-queue.ts:160-169`.
   - Independent probes executing compiled `dist/background/service-worker.js` + classic IIFE `dist/content/content-entry.js` (in `jsdom`) confirmed: `TOGGLE_CHAT_OPT_IN(chatId: "chat-B", enabled: false)` broadcasts `{ type: "CLEAR_SUGGESTIONS", chatId: "chat-B" }`; IIFE clears only `origin === "automatic" && chatId === "chat-B" && status !== "saved" && status !== "saving"` while preserving `context_menu`, `manual_input`, other chats, and `saving` items; rejects malformed `chatId` (`""`, `"   "`, `null`, extra fields) and untrusted senders (`sender.id !== runtimeId` or `sender.tab !== undefined`); enforces closed Shadow DOM (`hostEl.shadowRoot === null`) and `event.isTrusted`; and clears all items when `chatId` is omitted (`SET_CONSENT(false)` / `CLEAR_LOCAL_DATA`).
2. **Hermetic MV3 Audit & Static Hygiene**:
   - `tests/e2e-hardening-security-audit.test.ts` runs an isolated programmatic Vite build into `os.tmpdir()` (cleaned in `finally`) verifying least-privilege manifest (`storage`, `identity`, `identity.email`, `contextMenus`; `calendar.events.owned`; 4 origin-level `host_permissions`; zero `client_secret`/`web_accessible_resources`/`externally_connectable`), CSP, classic IIFE (`0` ES `import`/`export`, `0` `chrome.storage`, `0` `innerHTML`, closed Shadow DOM), SW chunk closure (`TRUSTED_CONTEXTS`, `getProfileUserInfo`, `0` `.email`), and `0` bundled secrets.
   - Independent repo audit across `210` files (`58` `src/` files): `0` `any` in `src/` (`tests/e2e-hardening-security-audit.test.ts` contains only the regex literal check), `0` default exports in `src/`/`tests/`, `0` circular imports across `.ts`/`.tsx` in `src/`, `0` CR bytes (`crFiles: []`), all `src/`/`tests/`/`eval/`/`plans/`/`docs/`/`*.sh` files `< 200` lines, and `100755` executable bits on all `3` `.sh` scripts.
3. **40-Case Synthetic Vietnamese Golden Dataset & Runner + Honest `NOT_RUN` Documentation**:
   - `eval/golden-vietnamese-synthetic.json` defines `40` `syn-01`..`syn-40` cases (`syntheticOnly: true`), `src/eval/golden-runner.ts` enforces schema/bounds/precision/recall/redaction leak detection (`40/40` pass, `0` leaks, `0` prefilter false skips/calls, `9` irrelevant zero-call cases), `docs/ARCHITECTURE.md` (Rev 3.1) accurately lists all `60` `src/` files (`missingFromArch: []`), and `README.md:30-38` honestly marks real Chrome MV3 unpacked loading and live Gemini/Google OAuth calls `NOT_RUN` offline with an accurate manual checklist.

---

## 4. Issues Requiring Resolution Before `PASS`

### Blocking Issues (`2`)
- **`B1` — Documented opt-in live evaluation CLI command (`README.md:27`) fails immediately (`tsx` undeclared) and `src/eval/live-eval-cli.ts` has no runnable CLI path**:
  - *Evidence*: Running `node --import tsx src/eval/live-eval-cli.ts` (copied verbatim from `README.md:27`) exits `1` with `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'tsx' imported from D:\zalo-smart-scheduler\`. `tsx` is absent from `package.json` (`dependencies`/`devDependencies`), `tsconfig.json:12` sets `"noEmit": true`, `vite.config.ts` emits no eval CLI artifact, and `node --experimental-strip-types src/eval/live-eval-cli.ts` (Node v22.16.0) also exits `1` with `ERR_MODULE_NOT_FOUND` on `../llm/gemini-extractor.js`.
  - *Required fix*: Provide a working, dependency-complete CLI invocation using declared repository tooling (keeping Chrome MV3 unpacked `dist/` clean of eval CLI artifacts; request `harness scope-approve` if modifying files outside `plans/e2e-hardening.md` such as `package.json` or adding a runner script), update `README.md:27` to that exact command, and add a real subprocess CLI test in `tests/e2e-hardening-golden-eval.test.ts` verifying empty `GEMINI_API_KEY` prints `NOT_RUN_MISSING_KEY` JSON with exit `0`.
- **`B2` — `tests/e2e-hardening-integration.test.ts` omits cross-module coverage explicitly required by `plans/e2e-hardening.md` Acceptance Criterion 1**:
  - *Evidence*: `plans/e2e-hardening.md:4` specifies E2E verification across `ZaloDomAdapter` + `ContentRuntimeController` + **Shadow DOM card** + `ServiceWorkerOrchestrator` + `GeminiExtractor` + `GoogleCalendarClient` + **React `PopupApp`/`OptionsApp`**, including **scroll/chat-switch suppression**. Currently `tests/e2e-hardening-integration.test.ts` does not import or render `OptionsApp`, does not dispatch a scroll-up historical prepend (`buildZaloDomFixture` sets `scrollHeight = clientHeight = 500` with `0` scroll events), calls `orchestrator.handleMessage` directly in Test 1 instead of triggering/asserting the Shadow DOM card save flow (`SuggestionCardController`), bypasses `parseContentPushMessage` in `setupE2eEnv()` (`line 104`), and sets `data-testid="chat-title"` (`line 44`) rather than `DEFAULT_ZALO_SELECTORS`'s `data-testid="chat-header-title"`.
  - *Required fix*: Update `tests/e2e-hardening-integration.test.ts` (staying `< 200` lines, pure LF) to exercise `OptionsApp` BYOK setup -> shared store/orchestrator, scroll-up suppression, `data-testid="chat-header-title"`, `parseContentPushMessage` on push messages, and Shadow DOM card save interaction (`SuggestionCardController.handleUserAction("save", { isTrusted: true })`).

### Non-Blocking Notes (`1`)
- **`NB1` — Circular-import resolver in `tests/e2e-hardening-security-audit.test.ts:112` skips `.tsx` targets**:
  - `m[1]!.replace(/\.js$/, ".ts")` maps `./PopupApp.js` / `./OptionsApp.js` / `./ManualInputPanel.js` to `.ts` paths absent from `graph` (and skips side-effect `import "..."` without `from`). Independent static traversal resolving `.ts` and `.tsx` confirmed `0` actual cycles; tighten `e2e-hardening-security-audit.test.ts` to resolve both `.ts` and `.tsx`.

---

## 5. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `npm run check` (`0` errors), 2x `npm run build` (`0` warnings, identical SHA-256 across all 9 emitted files), `102/102` Vitest tests, strict TS (`0` `any`, named exports only in `src/`, `0` cycles). |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`init.sh` 27/0, `audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **2 / 5** | `README.md:27` documents a non-working CLI command (`node --import tsx src/eval/live-eval-cli.ts`) referencing undeclared `tsx`, failing immediately on `npm ci` (`B1`). Otherwise `< 200` lines, pure LF, accurate `ARCHITECTURE.md` module map and honest `NOT_RUN` browser checklist. |
| 4. State Management | **5 / 5** | `harness verify --json` valid; `N1` scoped `CLEAR_SUGGESTIONS` preserves `context_menu`, `manual_input`, other chats, and `saving`/`saved` items in compiled SW + IIFE bundles while failing closed on malformed payloads/senders. |
| 5. Verification Mechanisms | **3 / 5** | Mandatory checks and `102/102` tests pass, but `src/eval/live-eval-cli.ts` `isCliEntry` is unrunnable/untested as a CLI process (`B1`), `tests/e2e-hardening-integration.test.ts` omits `OptionsApp`/scroll/Shadow DOM card save/push-parser checks from `plans/e2e-hardening.md` (`B2`), and cycle test skips `.tsx` (`NB1`). |
| 6. Scope Control | **5 / 5** | `npx harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | **5 / 5** | Clean V2 lifecycle and invariant `snapshotHash`/`fileCount`/`gitHead` binding across builds. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable previous `evaluations/` preserved, `harness gate` enforced. |
| 9. Evidence Quality | **4 / 5** | **`SPECIFIC`** — concrete file paths, verbatim test names, verbatim hashes, deterministic byte counts, and honest `NOT_RUN` browser/live API disclosure, though `README.md:27` CLI execution went unverified. |

- **Overall Average**: **`4.33 / 5.00`** | **Minimum Score**: **`2`** (`< 3` on `documentationQuality`) | **Evidence Quality**: **`4 / SPECIFIC`** | **Blocking Issues**: **`2`** | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`FAIL`** — Return to Generator (`status = "failed"`) via `npx harness gate evaluations/evaluation-record-e2e-hardening-iter-1.json --json` to resolve `B1`–`B2` (and `NB1`) in Iteration 2.
