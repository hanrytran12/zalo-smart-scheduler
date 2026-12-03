# Independent Evaluation Report — `e2e-hardening` (Iteration 2)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `e2e-hardening` (`Fixture Integration Tests, MV3 Security Audit & Golden Eval`)
- **Run ID**: `run-20261203214248-843f01de`
- **Iteration**: `2` (`e2e-hardening-iter-2`)
- **Evaluated At**: `2026-12-03T22:22:40.152Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:b1eb06fc2e1d5d7170c678d02ce397e16325703941e861c9fdd7c22c92ceca1e` (`203` files — verified verbatim before and after 2 consecutive `npm run build` runs and all probes via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `87649cc8283fa93cf6550f11635b3869379ac024` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "e2e-hardening"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `21` checked files)
- **Prior Immutable Artifacts**: `evaluations/evaluation-report-e2e-hardening-iter-1.md` and `evaluations/evaluation-record-e2e-hardening-iter-1.json` preserved unmodified.
- **JSON Record**: `evaluations/evaluation-record-e2e-hardening-iter-2.json`
- **Verdict**: **`PASS`** (Overall Average: `4.89 / 5.00`, Minimum Score: `4` on `verificationMechanisms`, Evidence Quality: `5 / SPECIFIC`, Blocking Issues: `0`, Non-Blocking Notes: `1`, Automatic FAIL Triggers: `0`)

---

## 2. Independent Verification Command Matrix

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `git rev-parse HEAD` | `0` | `PASS` | Yes | `87649cc8283fa93cf6550f11635b3869379ac024`. |
| 2 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:b1eb06fc2e1d5d7170c678d02ce397e16325703941e861c9fdd7c22c92ceca1e`, `fileCount: 203`, `gitHead: 87649cc8283fa93cf6550f11635b3869379ac024` (invariant pre/post 2x build & probes). |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `21` checked files within `plans/e2e-hardening.md`. |
| 4 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "e2e-hardening"`, `activePhase: "awaiting_review"`, `featureCounts: { pending: 0, pending-review: 1, failed: 0, pass: 7 }`. |
| 5 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors. |
| 6 | `npm run build` (2 consecutive runs) | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed `157` modules with `0` warnings (`409ms` / `652ms`); `IDENTICAL=True` SHA-256 across all `9` emitted files: `dist/content/content-entry.js` `133,752` B (`85D7EBA3...`), `dist/background/service-worker.js` `83,319` B (`9C8B2E16...`), `dist/manifest.json` `1,272` B (`9B96B571...`), zero eval CLI artifacts in `dist/`. |
| 7 | `npx vitest run --reporter=verbose` | `0` | `PASS` | Yes | Vitest v5.1.2: `28` test files passed, `103/103` tests passed (`0` failed, `0` skipped, `15.27s`), including all `7` tests across `tests/e2e-hardening-{integration,security-audit,golden-eval}.test.ts`. |
| 8 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 | Failed: 0 | Skipped: 1 (optional lint) | N/A: 0`. |
| 9 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 | Failed: 0` (all 6 subsystems verified). |
| 10 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 | Failed: 0`. |
| 11 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 | Failed: 0`. |
| 12 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |
| 13 | Exact `README.md:27` CLI (`GEMINI_API_KEY=""`) | `0` | `PASS` | No | Verified in both PowerShell and Git Bash (`bash -s`): exited `0`, printed `{"status":"NOT_RUN_MISSING_KEY","privacyNote":"Synthetic-only opt-in evaluation (P0-08)...","targetP95Ms":3000}`. |

---

## 3. Resolution Verification of Iteration-1 Findings & Feature 08 Acceptance Criteria

1. **`B1` Resolved — Runnable `README.md:27` Live-Eval CLI & Subprocess Test**:
   - `src/eval/live-eval-cli.ts` (`64` lines) exports `runLiveEvalCli()` alongside `runOptionalSyntheticLiveEval()` and `isCliEntry`.
   - `README.md:27` (`38` lines) invokes Vite SSR (`node --input-type=module -e "import { createServer } from 'vite'; ... s.ssrLoadModule('./src/eval/live-eval-cli.ts')).runLiveEvalCli() ..."`) using only declared `devDependencies` (`vite`), leaving `dist/` clean of eval CLI artifacts.
   - Executed verbatim in both PowerShell and Git Bash with `GEMINI_API_KEY=""` (exit `0`, valid `NOT_RUN_MISSING_KEY` JSON), and `tests/e2e-hardening-golden-eval.test.ts:125-139` (`executes the documented README CLI command in a subprocess and prints NOT_RUN_MISSING_KEY JSON cleanly`) independently exercises the exact command extracted from `README.md` in a child process (`GEMINI_API_KEY: ""`).
   - Isolated Vite SSR adversarial probes confirmed whitespace-only `GEMINI_API_KEY="   \t\n "` returns `NOT_RUN_MISSING_KEY` and tampered datasets (`syntheticOnly: false` or non-`syn-` case ID `"real-01"`) reject with `"Live evaluation refuses non-synthetic datasets per P0-08"`.
2. **`B2` Resolved — Cross-Module E2E Fixture Integration (`tests/e2e-hardening-integration.test.ts`, `183` lines)**:
   - Test 1 (`wires OptionsApp BYOK -> DOM/scroll suppression -> redaction -> Gemini -> Shadow card save -> Calendar POST -> N1 opt-out & revoke`): renders `<OptionsApp bridge={env.uiBridge} />` in `StrictMode`, saves `"AIzaE2eKey12345678"` through `TrustedStorageBarrier` + `OrderedLockCoordinator(L2_SETTINGS_CONSENT)` with zero plaintext DOM exposure, verifies `TEST_GEMINI_CONNECTION` (`"Kết nối Gemini API thành công."`), builds DOM fixture with `data-testid="chat-header-title"` matching `DEFAULT_ZALO_SELECTORS`, suppresses irrelevant + `scrollUpPrepend` (`scrollTop = 100` on `1200/500` list with `scroll` event -> `0` Gemini calls), verifies OTP `847291` redaction before Gemini call, confirms closed Shadow DOM (`shadowRoot === null`), rejects forged `handleUserAction("save", { isTrusted: false })` and cross-tab `ZALO_TAB_2` confirmation, saves via `controller.getCard().handleUserAction("save", { isTrusted: true })` (`1` Calendar POST, `status === "saved"`), routes SW pushes through `parseContentPushMessage`, verifies `N1` scoped `TOGGLE_CHAT_OPT_IN("chat-B", false)` clears `"s-chat-b"` while keeping `context_menu`, switches chat (`chat-C`), and revokes consent (`size === 0`).
   - Test 2 (`supports Popup Manual Input ambiguous draft recovery and UTC Calendar Template URL fallback when OAuth fails`): renders `<PopupApp />`, keeps `"Lưu Calendar"` disabled until `startTime`/`endTime` are completed, and renders safe UTC Template URL (`action=TEMPLATE`, `20261210T070000Z%2F20261210T080000Z`).
3. **`NB1` Resolved — `.tsx`/Side-Effect Cycle Resolver & Static Hygiene**:
   - `tests/e2e-hardening-security-audit.test.ts:111-114` (`131` lines) matches both `from` and side-effect relative imports across `.ts`, `.tsx`, and `.mts`.
   - Independent repo hygiene audit across `176` files (`58` `src/` modules): `over200: []`, `crFiles: []`, `anyInSrc: []`, `defaultExportsInSrcTests: []`, `cycleCount: 0`, `missingFromArch: []` in `docs/ARCHITECTURE.md`, and `100755` executable mode on all `3` `.sh` scripts.
4. **Compiled MV3 Bundle & `N1` Probes + Honest `NOT_RUN` Documentation**:
   - Independent probes executing built `dist/content/content-entry.js` (`jsdom` + `vm`) and `dist/background/service-worker.js` (`chrome.*` mocks) verified closed Shadow DOM (`shadowRoot === null`), `javascript:` URL stripping, rejection of untrusted senders and malformed `CLEAR_SUGGESTIONS`, exact scoped `CLEAR_SUGGESTIONS` broadcast `{ chatId: "chat-B" }` retaining `context_menu` and `saving` items, and `GET_ACTIVE_CHAT_CONTEXT`.
   - Real Chrome MV3 unpacked loading, DevTools verification, and live Gemini/Google OAuth/Calendar calls remain honestly marked `NOT_RUN` offline (`README.md:30-38`, `evaluation-request.md:29`).

---

## 4. Non-Blocking Notes (`1`)
- **`NB1` — Temp file location in `tests/e2e-hardening-golden-eval.test.ts:115`**: The non-synthetic refusal test writes its temporary JSON fixture to `node_modules/.cache-bad-eval.json` (cleaned in `finally`) rather than `os.tmpdir()`. Hermetically passing with zero leftovers (`node_modules/` is gitignored), though `os.tmpdir()` would match `tests/e2e-hardening-security-audit.test.ts:22`.

---

## 5. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `npm run check` (`0` errors), 2x `npm run build` (`0` warnings, `IDENTICAL=True` SHA-256 across all 9 dist files), `103/103` Vitest tests, strict TS (`0` `any` in `src/`, named exports only, `0` circular imports across `.ts`/`.tsx`/`.mts`). |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`init.sh` 27/0, `audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **5 / 5** | `README.md` (`38` lines) documents a working Vite SSR `runLiveEvalCli()` command verified directly and in subprocess, plus an accurate offline `NOT_RUN` Chrome MV3 checklist; `docs/ARCHITECTURE.md` (`41` lines) covers all `58` `src/` modules; pure LF, all `< 200` lines. |
| 4. State Management | **5 / 5** | `harness verify --json` valid; canonical state + projections consistent; `N1` scoped `CLEAR_SUGGESTIONS` verified across source and compiled SW + IIFE bundles with fail-closed validation. |
| 5. Verification Mechanisms | **4 / 5** | `init.sh`, `audit-harness.sh`, `ci-verify.sh`, `103/103` offline tests (cross-module `OptionsApp`/`PopupApp`/DOM/scroll/Shadow DOM/push integration, hermetic MV3 audit, 40-case golden eval, CLI subprocess), and compiled probes all pass; minor `NB1` temp-path polish noted and real Chrome/live API remain `NOT_RUN`. |
| 6. Scope Control | **5 / 5** | `npx harness scope-check --json` reports `inScope: true`, `violations: []` (`21` checked files strictly within `plans/e2e-hardening.md`). |
| 7. Session Lifecycle | **5 / 5** | Clean V2 lifecycle and invariant `snapshotHash`/`fileCount`/`gitHead` binding across builds and probes with zero leftover artifacts. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable Iter-1 artifacts preserved unmodified, Iter-2 report + bound JSON record applied strictly via `npx harness gate`. |
| 9. Evidence Quality | **5 / 5** | **`SPECIFIC`** — exact file paths, line counts, verbatim test names, verbatim `snapshotHash`/`gitHead`, SHA-256 hashes, CLI outputs, and honest `NOT_RUN` disclosure 100% independently reproduced. |

- **Overall Average**: **`4.89 / 5.00`** | **Minimum Score**: **`4`** (`>= 3`) | **Evidence Quality**: **`5 / SPECIFIC`** | **Blocking Issues**: **`0`** | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`PASS`** — Authorize `status = "pass"` for `e2e-hardening` via `npx harness gate evaluations/evaluation-record-e2e-hardening-iter-2.json --json`.
