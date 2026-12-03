# Independent Evaluation Report — `zalo-dom-observer` (Iteration 2)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `zalo-dom-observer` (`Zalo Web DOM Adapter & Shadow DOM Suggestion Card`)
- **Run ID**: `run-20261203191752-23b5565b`
- **Iteration**: `2` (`zalo-dom-observer-iter-2`)
- **Evaluated At**: `2026-12-03T20:04:19.632Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:4ff450c1bd05e8e8a3733529292f46a4a1d2b3b1bc581548765dc695f05dab9f` (`179` files — verified verbatim before and after `npm run build` via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `cd10850f8d6ab5d9fcd620ad935b1ed4d015ec88` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "zalo-dom-observer"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `approvedExpansions: []` across `20` checked files)
- **Iter-1 Immutability Check**: Preserved intact and unmodified (`evaluations/evaluation-report-zalo-dom-observer-iter-1.md`: `21,987` bytes, `0` CR, sha256 `46ba3de324a7f52028bef9f1596e010e7def8d02274fd99855e2ce3634cd1cbb`; `evaluations/evaluation-record-zalo-dom-observer-iter-1.json`: `7,882` bytes, `0` CR, sha256 `29ae61812c439784b3197dd904560a998e40d095e07efd307b8253cbd8883c82`)
- **JSON Record**: `evaluations/evaluation-record-zalo-dom-observer-iter-2.json`
- **Verdict**: **`PASS`** (Overall Average: `4.89 / 5.00`, Minimum Score: `4` on `verificationMechanisms`, Evidence Quality: `5 / SPECIFIC`, Blocking Issues: `0`, Non-Blocking Notes: `3`, Automatic FAIL Triggers: `0`)

> All 11 mandatory CLI checks pass (`exit 0`), all `79` offline deterministic tests (`19` files, including all `11/11` verbatim `zalo-dom-observer` test names) pass, `dist/content/content-entry.js` builds deterministically across two consecutive builds at exactly `133,320` disk bytes as a classic IIFE (`0` warnings, `new vm.Script()` classic parse OK, `0` ES `import`/`export`, `0` Node globals, `0` `chrome.storage`, `0` `innerHTML`/`outerHTML`/`insertAdjacentHTML`, `0` `eval`/`new Function`), static hygiene is spotless across `93` checked repo files (`over200=0`, `crTotal=0`, `0` `any`, named exports only in `src/`, `0` circular imports, `100755` executable bits on `.sh` scripts), and `7` isolated adversarial probe suites (including direct execution of the built IIFE bundle) independently confirmed full resolution of all 5 Iter-1 blocking issues (`B1`–`B5`) and Iter-1 non-blocking polish items (`NB1`–`NB5`).

---

## 2. Independent Verification Command Matrix

All 11 verification commands were executed freshly on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:4ff450c1bd05e8e8a3733529292f46a4a1d2b3b1bc581548765dc695f05dab9f`, `fileCount: 179`, `gitHead: cd10850f8d6ab5d9fcd620ad935b1ed4d015ec88` (invariant pre/post build). |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "zalo-dom-observer"`, `activePhase: "awaiting_review"`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 20 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` | `0` | `PASS` | Yes | `vite build` (v8.4.1) exited `0` with `0` warnings (`182ms`/`172ms`); emitted classic IIFE `dist/content/content-entry.js` deterministically at exact `133,320` bytes across 2 consecutive builds (sha256 `256506650c20df89e36a71daad4762b775bec28957f302527b5098656e0fc85f`, `vmCompileOk=true`, `hasEsImport=false`, `hasEsExport=false`, `hasChromeStorage=false`, `hasInnerHTML=false`, `hasProcessDot=false`, `hasEval=false`, `hasNewFunction=false`). |
| 6 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `19` test files passed, `79` passed / `0` failed / `0` skipped; verbose run reproduced all `11/11` `zalo-dom-observer` test names in `evaluation-request.md` verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Static Hygiene & Code Inspection

Independently inspected `vite.config.ts`, all 7 modules in `src/content/`, all 3 test files (`tests/zalo-dom-observer-{adapter,card,hardening}.test.ts`), `plans/zalo-dom-observer.md`, `evaluation-request.md`, `loop-state.md`, `dist/manifest.json`, and `dist/content/content-entry.js`:

- **Line counts & pure LF (`93` repo files checked: `over200=[]`, `withCr=[]`)**:
  - `vite.config.ts`: `77` lines (`0` CR, Vite-required default export)
  - `src/content/dom-selectors.ts`: `179` lines (`0` CR)
  - `src/content/zalo-dom-adapter.ts`: `192` lines (`0` CR)
  - `src/content/suggestion-queue.ts`: `171` lines (`0` CR)
  - `src/content/card-dom.ts`: `124` lines (`0` CR)
  - `src/content/suggestion-card.ts`: `179` lines (`0` CR)
  - `src/content/content-controller.ts`: `190` lines (`0` CR)
  - `src/content/content-entry.ts`: `99` lines (`0` CR)
  - `tests/zalo-dom-observer-adapter.test.ts`: `187` lines (`0` CR)
  - `tests/zalo-dom-observer-card.test.ts`: `188` lines (`0` CR)
  - `tests/zalo-dom-observer-hardening.test.ts`: `174` lines (`0` CR)
  - `plans/zalo-dom-observer.md`: `27` lines (`0` CR); `evaluation-request.md`: `39` lines (`0` CR); `loop-state.md`: `24` lines (`0` CR)
- **Strict TS, Forbidden APIs & Git Modes**: `0` `any`, named exports only across all `src/` files, `0` circular imports across `src/`, `0` occurrences of `chrome.storage`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval(`, or `new Function` in `src/content/` and built `dist/content/content-entry.js`; `git ls-files --stage` confirms `100755` on `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`; `dist/manifest.json` wires `content_scripts[0].js = ["content/content-entry.js"]` scoped strictly to `["https://chat.zalo.me/*"]`.

---

## 4. Independent Adversarial Verification of Iter-1 Fixes (`B1`–`B5`, `NB1`–`NB5`)

Executed `7` isolated probe groups in `<scratch>/adversarial-probes.mjs` (both directly against the built classic IIFE `dist/content/content-entry.js` and against out-of-repo compiled TypeScript output from `src/`, with zero repo mutations):

1. **Probe 1 (Built IIFE Origin Guard)**: Evaluating `dist/content/content-entry.js` on `https://evil.example.com/chat` registers `0` `onMessage` listeners, sends `0` runtime messages, and mounts `0` DOM hosts.
2. **Probe 2 (B2 — Built IIFE Fail-Closed Sender & Null-Safe Zod Push Validation)**:
   - `{ type: "PUSH_SUGGESTION", item: null }` throws `false` and mounts `0` hosts.
   - `sender = {}` (`sender.id === undefined`), `sender = { id: "evil-ext" }`, and `sender = { id: "ext-real-1", tab: { id: 9 } }` are all rejected (`0` hosts mounted).
   - Malformed payloads (`extraEvil` unknown field, `confidence: 99`) are rejected by strict Zod `ContentPushMessageSchema`.
   - Authorized extension sender (`{ id: "ext-real-1" }`, `tab === undefined`) mounts `#zss-floating-host` with closed Shadow DOM (`host.shadowRoot === null` from host page).
3. **Probe 3 & Probe 4 (B1 — Pre-Slice Boundary Redaction, Surrogate Safety & Perf)**:
   - On built IIFE, a `> 1,500`-char live DOM message with a 16-digit card number and OTP straddling char `1,500` emits a valid `EXTRACT_AUTOMATIC` request passing `parseExtensionRequest` (`ok: true`, `sentTextLen: 1492`, `leaksCardPrefix: false`, `leaksCardSuffix: false`, `leaksOtp: false`).
   - Hyphenated cards (`1234-5678-9012-3456`) and parenthesized credentials (`(mk la Pass@2026)`) straddling char `1,500` leak `0` secret characters; emoji surrogate boundary yields `hasLoneHighSurrogate: false`; 50KB message redacts and slices in `1.74ms`.
4. **Probe 5 (B3 + NB1–NB4 — SPA Chat Switch, List Swap, Empty Hydration, Tall Message, Baseline Context)**:
   - 2-tick SPA chat switch (`data-chat-id` change -> `list.replaceChildren`) emits `0` historical suggestions, and a subsequent live reply in Chat B carries `["b-h1", "b-h2", "b-live"]` strictly within `chat-B` (`0` Chat A leakage into `SingleChatWindowBuffer`).
   - Full `listEl` DOM node swap (`chatRoot.replaceChild(newList, list)`) emits `0` historical suggestions.
   - 1-message empty-chat hydration with explicit past timestamp (`now - 6_000`) emits `0` suggestions.
   - Tall (`300px`) live message appended at bottom before auto-scroll emits cleanly (`tallMsgEmitted: true`, NB2) with baseline scheduling context (`nb4BaselineContextIds: ["f0", "f-tall"]`, `nb4PrefilterPass: true`, NB4), while scrolled-up insertions remain suppressed (`scrolledUpSuppressed: true`).
   - 2-phase empty skeleton fill (NB1) and live insert before trailing `.typing-indicator` sibling (NB3) are also verified by unit tests in `tests/zalo-dom-observer-hardening.test.ts`.
5. **Probe 6 (B4 — Closed Shadow DOM, `amPm` Ambiguity Gating & Unsafe URL Stripping)**:
   - `document.getElementById("zss-floating-host")?.shadowRoot === null` blocks host-page traversal and input tampering.
   - `ambiguous` draft with `missingFields: ["amPm"]` starts with `saveBtn.disabled === true`, rejects untrusted `confirm-ambiguity`, and enables Save after trusted `confirm-ambiguity` (or time edit).
   - Unsafe calendar links (`https://calendar.google.com/calendar/render?action=TEMPLATE&key=AIzaSySecretLeak`, `https://calendar.google.com/../evil`, `javascript:`, off-origin URLs) are stripped (`hasCalendarLinkAfterBadUrls: false`).
6. **Probe 7 (B5 + NB5 — `stop()`/Restart `lifecycleEpoch`, Schema Validation, Saving Protection & Focus Preservation)**:
   - `stop()` during in-flight `EXTRACT_AUTOMATIC`, `stop()` + immediate `start()` restart (`queueAfterStopStart: 0`), and `stop()` during in-flight `CREATE_CALENDAR_EVENT` (`hostAfterSavePostStop: false`) prevent all post-stop/stale card resurrection.
   - Mismatched `response.data.chatId` and invalid `response.data.draft` (`title: null` on `status: "found"`) are rejected (`queueAfterBadDraft: 0`).
   - Equal-revision `enqueue` preserves `"saving"` items (`statusAfterEqualRev: "saving"`), higher revision updates (`statusAfterHigherRev: "suggested"`), and out-of-chat `handleSave` completion skips `card.render()` (`sameInputNodePreserved: true`, NB5).

---

## 5. Issues

### Blocking Issues
- None (`0`). All 5 Iter-1 blocking issues (`B1`–`B5`) and all acceptance criteria (`AC-04`, `AC-07`, `AC-13`, `AC-19`) are independently verified resolved.

### Non-Blocking Notes (Optional Polish in Follow-Up Features)
- **NB1 (`src/content/suggestion-card.ts:86-88, 151-153`)**: On an `ambiguous` draft where `startISO`/`endISO` are already present and `missingFields` is `["amPm"]`, editing only `title` (or `date`) currently marks `resolvedAmbiguityKeys` resolved without editing `startTime`/`endTime` or clicking `confirm-ambiguity`; similarly, `status === "ambiguous"` drafts with `missingFields: []` and non-null `ambiguityNote` skip `requiresAmbiguityResolution()`. Matching the edited field against `missingFields` (and checking `missingFields.length > 0 || ambiguityNote !== null`) would tighten ambiguity gating further.
- **NB2 (`src/content/content-entry.ts:43`, `src/content/content-controller.ts:144,154`)**: Use `sender != null` (instead of `sender !== undefined`) in `isAuthorizedExtensionSender()` to guard against JS `null` callers in tests, check `response.data != null` before dereferencing `response.data.status` in `handleNewMessageWindow()`, and use `Number.isFinite(response.data.confidence)` instead of `typeof === "number"`.
- **NB3 (`tests/zalo-dom-observer-hardening.test.ts`, `src/content/zalo-dom-adapter.ts:136`)**: Add dedicated regression tests for `NB2` (tall `> 80px` live message when `wasNearBottom === true`) and `NB5` (equal-revision `"saving"` protection and out-of-chat `handleSave` focus preservation), and refresh `this.baselineSeededAtMs = this.nowMs()` inside `resetAndSeed()` for delayed lazy `listEl` mounts.

---

## 6. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit`, `vite build` (`0` warnings, deterministic `133,320`-byte classic IIFE `dist/content/content-entry.js` with `0` ES `import`/`export`, `0` Node globals, `0` `chrome.storage`, `0` `innerHTML`/`eval`/`new Function`), and `vitest` (`79/79`) exit `0`; strict TS, `0` `any`, named exports only in `src/`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0, `100755` executable bits). |
| 3. Documentation Quality | **5 / 5** | `plans/zalo-dom-observer.md` (`27`), `evaluation-request.md` (`39`), `loop-state.md` (`24`), and all `93` checked repo files strictly `< 200` lines (`over200=0`) with pure LF (`crTotal=0`) and zero factual discrepancies. |
| 4. State Management | **5 / 5** | `npx harness verify --json` valid, invariant `snapshotHash` pre/post build, clean `running`/`lifecycleEpoch` cancellation on `stop()`/restart, clean 2-tick SPA & `listEl`-swap re-seeding without cross-chat buffer leaks, and `SuggestionQueueStore` `"saving"` protection. |
| 5. Verification Mechanisms | **4 / 5** | All 11 mandatory checks, `79/79` offline tests (including `5` targeted Iter-2 hardening tests), and `7/7` independent adversarial probe groups pass; `-1` for minor test/edge gaps noted in `NB1`–`NB3`. |
| 6. Scope Control | **5 / 5** | Strictly scoped to `zalo-dom-observer`; `npx harness scope-check --json` reports `inScope: true`, `violations: []` across `20` checked files. |
| 7. Session Lifecycle | **5 / 5** | Clean bounded retry cycle (`Iteration 2/3`), invariant bound `snapshotHash`/`fileCount`/`gitHead`, zero temporary artifacts in repo. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable Iter-1 artifacts preserved verbatim, strict `npx harness gate` enforcement. |
| 9. Evidence Quality | **5 / 5** | **`SPECIFIC`** — All `12` file line counts, `11/11` verbatim test names, `snapshotHash`, `fileCount`, `gitHead`, exact `133,320`-byte deterministic IIFE bundle size, and all command results 100% independently reproduced. |

- **Overall Average**: **`4.89 / 5.00`** | **Minimum Score**: **`4`** (`>= 3`) | **Evidence Quality**: **`5 / SPECIFIC`** (`>= 4`) | **Blocking Issues**: **`0`** | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`PASS`** — Authorize `zalo-dom-observer` via `npx harness gate evaluations/evaluation-record-zalo-dom-observer-iter-2.json --json`.
