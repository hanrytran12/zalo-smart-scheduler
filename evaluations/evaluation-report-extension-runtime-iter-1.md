# Independent Evaluation Report — `extension-runtime` (Iteration 1)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `extension-runtime` (`Service Worker Orchestrator, Context Menu & Popup/Options UI`)
- **Run ID**: `run-20261203200728-9116f2f4`
- **Iteration**: `1` (`extension-runtime-iter-1`)
- **Evaluated At**: `2026-12-03T20:46:45.428Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:317953dbefff9df03ad6ad9b8d30a384731c047b38b530c1f6faa74f9da8b959` (`193` files — verified verbatim before and after 2 consecutive `npm run build` runs via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `416d667450c0d2c59d05c3b4e759f1de4749a1d7` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "extension-runtime"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `approvedExpansions: []` across `24` checked files)
- **JSON Record**: `evaluations/evaluation-record-extension-runtime-iter-1.json`
- **Verdict**: **`FAIL`** (Overall Average: `4.22 / 5.00`, Minimum Score: `2` on `stateManagement`, Evidence Quality: `4 / SPECIFIC`, Blocking Issues: `3`, Automatic FAIL Triggers: `0`)

> All 11 mandatory CLI checks pass (`exit 0`), all `90/90` deterministic offline tests (`23` files, including all `11/11` verbatim new `extension-runtime` test names) pass, static hygiene is spotless (`over200 = 0`, `crTotal = 0`, `0` `any`, named exports only across `src/`, `0` circular imports, `100755` executable bits on `.sh`), and `dist/content/content-entry.js` builds deterministically across 2 consecutive runs (`133,522` disk bytes, identical SHA-256 `EFA5000194C3ECDB38F862AD36989B27C7AA62D0F0EAFBB4426C6C9FCFDC9409`, `0` warnings, `0` ES `import`/`export`, `0` `chrome.storage`, `0` `innerHTML`/`eval`). However, independent MV3 security review and isolated compiled adversarial probing reproduced **3 concrete blocking defects (`B1`–`B3`)**: real Chrome MV3 full-tab `options_page` senders (which include `sender.tab`) are rejected fail-closed with `UNAUTHORIZED_SENDER (DISALLOWED_CONTENT_URL)`, SW-boot stale `"Extracting"` reaping (`> 30s` -> `Failed / SW_RESTARTED`, mandated by `docs/RELIABILITY.md:18`) is completely unimplemented (permanently wedging interrupted extractions across SW restarts), and `CLEAR_LOCAL_DATA("watched_chats")` / `TOGGLE_CHAT_OPT_IN(enabled: false)` fail to abort or discard in-flight automatic extractions (committing stale `"Suggested"` cards for unwatched/deleted chats, alongside a non-atomic consent+opt-in TOCTOU window).

---

## 2. Independent Verification Command Matrix

All 11 verification commands were executed freshly on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:317953dbefff9df03ad6ad9b8d30a384731c047b38b530c1f6faa74f9da8b959`, `fileCount: 193`, `gitHead: 416d667450c0d2c59d05c3b4e759f1de4749a1d7` (invariant pre/post 2x build). |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "extension-runtime"`, `activePhase: "awaiting_review"`, `featureCounts: { pending: 1, pending-review: 1, failed: 0, pass: 6 }`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 24 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` (2 consecutive runs) | `0` | `PASS` | Yes | `vite build` (v8.4.1) exited `0` with `0` warnings on both runs (`507ms` / `310ms`); `dist/content/content-entry.js` deterministic disk size `133,522` bytes with identical SHA-256 `EFA5000194C3ECDB38F862AD36989B27C7AA62D0F0EAFBB4426C6C9FCFDC9409` (`hasEsImport=false`, `hasEsExport=false`, `hasChromeStorage=false`, `hasInnerHtml=false`, `hasEval=false`); `dist/background/service-worker.js` `75.71 kB`, `dist/manifest.json` `1.25 kB`, Popup & Options HTML/JS emitted with valid relative paths. |
| 6 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `23` test files passed, `90/90` tests passed (`0` failed, `0` skipped); reproduced all `11/11` new `extension-runtime` test names verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF endings, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Static Hygiene, MV3 Security Audit & Verified Strengths

Independently inspected all 13 created/modified `src/` files, all 4 new test files, `plans/extension-runtime.md`, `evaluation-request.md`, `loop-state.md`, `dist/manifest.json`, `dist/content/content-entry.js`, `dist/background/service-worker.js`, and `dist/src/ui/{popup,options}/index.html`:

- **Line counts & LF hygiene (`240` workspace files audited; `over200 = []`, `hasCR = []`, `anyHits = []`, `defaultExportHits = []`, `cycles = []`)**:
  - `src/background/`: `sender-guard.ts` (`106`), `scoped-wipe.ts` (`80`), `runtime-store.ts` (`176`), `extraction-handler.ts` (`158`), `orchestrator.ts` (`194`), `service-worker.ts` (`151`).
  - `src/content/`: `content-entry.ts` (`114`).
  - `src/ui/`: `shared/runtime-bridge.ts` (`135`), `popup/ManualInputPanel.tsx` (`177`), `popup/PopupApp.tsx` (`168`), `popup/main.tsx` (`15`), `options/OptionsApp.tsx` (`164`), `options/main.tsx` (`15`).
  - `tests/`: `extension-runtime-security.test.ts` (`188`), `extension-runtime-flows.test.ts` (`179`), `extension-runtime-lifecycle.test.ts` (`180`), `extension-runtime-ui.test.ts` (`187`).
  - `plans/extension-runtime.md` (`36`), `evaluation-request.md` (`44`), `loop-state.md` (`23`).
- **5-Axis MV3 Security & Privacy Audit**:
  1. *Manifest least-privilege*: `dist/manifest.json` keeps `permissions: ["storage", "identity", "contextMenus"]`, origin-only `host_permissions` (4 approved origins), `calendar.events.owned` scope, zero `web_accessible_resources`, zero `externally_connectable`.
  2. *CSP & zero remote code*: `script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';`, `0` `eval`/`new Function` in built bundles.
  3. *DOM & isolated-world boundaries*: `dist/content/content-entry.js` has `0` `chrome.storage` and `0` `innerHTML`/`outerHTML`/`insertAdjacentHTML`. Built IIFE `GET_ACTIVE_CHAT_CONTEXT` (`Probe 6`) returns `{ chatId, label }` strictly for authorized extension senders (`sender.id === runtimeId && sender.tab === undefined`) and ignores content-script or `null` senders. `ManualInputPanel` (`Probe 8a`) enforces `amPm` ambiguity resolution before enabling Save and rejects malicious `javascript:alert(1)` links (`maliciousLinkRendered: false`).
  4. *Cross-context messaging & concurrency*: Content script is blocked from manual extraction, opt-in toggle, consent, wipe, auth, status, and confirming `manual_input` suggestions (`UNAUTHORIZED_SENDER`). Five concurrent tabs (`Probe 5`) deduplicate to `1` Gemini HTTP call; shared all-attempt rate limit (`10` attempts / `60s`) enforces across mixed `automatic`, `context_menu`, `manual_input`, and `TEST_GEMINI_CONNECTION` calls. Mandatory redaction masks OTP, 16-digit card numbers, and passwords across all 3 sources (`Probe 7`, `leakedAnySecret: false`), and `SET_CONSENT(false)` during an in-flight Calendar `POST /events` (`Probe 4`) preserves `unknown_external_outcome` without resurrecting `SUGGESTIONS` or `MSG_DEDUPE`.
  5. *Secrets & Privacy*: `PublicExtensionStatus` never exposes raw Gemini API keys or OAuth tokens; `OptionsApp` uses `type="password"` and clears the input on save without ever re-rendering the raw key; Popup and Options prominently disclose Paid vs. Unpaid Gemini ToS and BYOK != local processing.

---

## 4. Blocking Issues (Must Fix Before PASS)

### B1. Real Chrome MV3 full-tab `options_page` sender is rejected with `UNAUTHORIZED_SENDER (DISALLOWED_CONTENT_URL)`
- **Location**: `src/background/sender-guard.ts` (lines `35–76`) paired with `src/manifest-config.ts:119` (`dist/manifest.json:42`).
- **Independent Reproduction (`Probe 1`)**:
  - `manifest.json` declares `"options_page": "src/ui/options/index.html"`. In Google Chrome MV3, `"options_page"` opens in a full browser tab (`chrome-extension://<runtimeId>/src/ui/options/index.html`), so Chromium populates `MessageSender.tab` (per Chrome/WebExtensions `runtime.MessageSender`: *"This property will only be present when the connection was opened from a tab (including content scripts)"*).
  - Calling `classifyExtensionSender({ id: RUNTIME_ID, url: "chrome-extension://<id>/src/ui/options/index.html", frameId: 0, tab: { id: 42, url: "chrome-extension://<id>/src/ui/options/index.html" } }, RUNTIME_ID)` skips the `if (sender.tab === undefined)` block (line `35`), falls through to the content-script branch (lines `66–76`), and returns **`{ ok: false, reason: "DISALLOWED_CONTENT_URL" }`** (`UNAUTHORIZED_SENDER`).
  - **Impact**: In real Chrome unpacked execution, **100% of `OptionsApp` SW requests fail** (`GET_EXTENSION_STATUS`, `TEST_GEMINI_CONNECTION`, and `SET_CONSENT` grant/revoke). The existing test (`tests/extension-runtime-security.test.ts:15`) only mocked `OPTIONS_SENDER` with `tab: undefined`.
- **Required Fix**:
  - Allow `OPTIONS_PATHS` when `sender.id === runtimeId`, `parsed.protocol === "chrome-extension:"`, `parsed.host === runtimeId.toLowerCase()`, `(sender.frameId === undefined || sender.frameId === 0)`, and either `sender.tab === undefined` (embedded `options_ui`) **or** a top-level extension tab where `sender.tab.url` (if present) parses to the same `chrome-extension://<runtimeId>` options path (continuing to reject non-zero `frameId` and non-extension `sender.tab.url` like `https://chat.zalo.me`).
  - Keep `POPUP_PATHS` / `manual_input` strictly requiring `sender.tab === undefined` per `docs/ARCHITECTURE.md:20`.
  - Add unit tests covering full-tab `options_page` (`sender.tab` present -> accepted), embedded `options_ui` (`sender.tab === undefined` -> accepted), spoofed `options` inside a Zalo iframe (`frameId !== 0` or `tab.url = https://chat.zalo.me/` -> rejected), and `popup` in a tab (`sender.tab` present -> rejected).

### B2. Missing SW-boot stale `"Extracting"` reaping (`> 30s` -> `Failed / SW_RESTARTED`) permanently wedges interrupted extractions across SW restarts
- **Location**: `src/background/orchestrator.ts` (lines `56–61`), `src/background/runtime-store.ts` (lines `91–97`), and `docs/RELIABILITY.md:18`.
- **Independent Reproduction (`Probe 2`)**:
  - `docs/RELIABILITY.md:18` explicitly requires: *"On SW boot, `TrustedStorageBarrier` enforces `TRUSTED_CONTEXTS` on `chrome.storage.local` (failing closed on rejection), **reaps stale `Extracting` entries (`> 30s`)**, and reconciles `saving` writes..."*
  - `src/domain/lifecycle.ts:23` defines `ExtractionFailureMeta.code = "SW_RESTARTED"` for this path, but zero code in `src/background/` invokes it or reaps stale `"Extracting"` records.
  - Seeding `chrome.storage.session` (`zss_suggestions_v1`, which persists across MV3 SW restarts) with an orphaned `"Extracting"` record aged `50s` (`updatedAt = 50_000`, `nowMs = 100_000`) and running `await orchestrator.triggerBootReconciliation()` left `stateAfterBootReconcile: "Extracting"` (`failureAfterBootReconcile: null`).
  - Sending a subsequent `EXTRACT_AUTOMATIC` for that message returned `{ ok: true, data: { status: "skipped" } }` (`extractCallsAfterReboot: 0`) because `hasActiveSuggestionForFingerprint()` (`runtime-store.ts:95`) treats any record with `state !== "Dismissed" && state !== "Failed"` as active forever, and `upsertBoundedSuggestionQueue` never evicts `"Extracting"` entries.
- **Required Fix**:
  - Implement `reapStaleExtractingSuggestions(staleAfterMs = 30_000)` in `ServiceWorkerRuntimeStore` (under `L5_SUGGESTIONS`), transitioning any `"Extracting"` item with `nowMs() - item.updatedAt > staleAfterMs` via `transitionSuggestionRecord(item, "Failed", { failure: { kind: "extraction", code: "SW_RESTARTED", retryable: true, attemptsUsed: 0, failedAt: now } }, now)`.
  - Run stale-`Extracting` reaping inside `ServiceWorkerOrchestrator.triggerBootReconciliation()` (alongside `calendarClient.reconcilePendingWrites()`).
  - Add deterministic unit tests proving stale `> 30s` `"Extracting"` records transition to `"Failed"` (`code: "SW_RESTARTED"`, `retryable: true`) on boot (while fresh `<= 30s` `"Extracting"` records remain untouched) and that re-extraction after SW reboot succeeds cleanly.

### B3. `CLEAR_LOCAL_DATA("watched_chats")` and `TOGGLE_CHAT_OPT_IN(enabled: false)` fail to abort or discard in-flight automatic extractions (plus non-atomic consent+opt-in TOCTOU)
- **Location**: `src/background/orchestrator.ts` (lines `108–116`, `136–145`), `src/background/extraction-handler.ts` (lines `59–62`, `128–156`), `src/background/scoped-wipe.ts` (lines `31–38`), `src/background/runtime-store.ts` (lines `71–78`).
- **Independent Reproduction (`Probe 3`)**:
  - When `CLEAR_LOCAL_DATA` (`scope: "watched_chats"`) executes while an `automatic` extraction for `chat-A` is awaiting Gemini: `orchestrator.ts:138,142` skips `abortAllInFlight()` and `CLEAR_SUGGESTIONS`, `scoped-wipe.ts:31–38` does not advance `wipeGeneration`, and `extraction-handler.ts:146` does not re-check opt-in before committing. Result: `clearWatchedChats_aborted: false`, `clearWatchedChats_replyStatus: "suggested"`, and `clearWatchedChats_committedSuggestedForUnwatched: true`.
  - When `TOGGLE_CHAT_OPT_IN` (`chatId: "chat-B", enabled: false`) executes while an `automatic` extraction for `chat-B` is awaiting Gemini: `optOutToggle_replyStatus: "suggested"` — a suggestion card is still committed and returned for an explicitly opted-out chat.
  - Additionally, `orchestrator.ts:111–113` checks `readConsent()` and then writes `toggleWatchedChat()` in two separate `L2_SETTINGS_CONSENT` lock acquisitions, creating a TOCTOU gap where a concurrent `SET_CONSENT(false)` can be followed by an enabled `watched_chats` write.
- **Required Fix**:
  - Track in-flight `AbortController` metadata (`origin`, `chatId`) in `ExtractionOrchestrationHandler` to abort matching `automatic` extractions on `TOGGLE_CHAT_OPT_IN(enabled: false)` (for that `chatId`) and all `automatic` extractions on `CLEAR_LOCAL_DATA("watched_chats")` (leaving `manual_input` unaffected), and broadcast `CLEAR_SUGGESTIONS` (or clear matching automatic suggestions in session storage) when `watched_chats` is wiped.
  - Before committing `"Suggested"` for `origin === "automatic"`, atomically verify `consent.granted && consent.wipeGeneration === startGeneration && watchedChats[chatId]?.enabled === true` under `L2_SETTINGS_CONSENT -> L5_SUGGESTIONS`, discarding stale automatic results as `{ status: "skipped" }` if the chat is no longer opted in.
  - Check `consent.granted` atomically inside `toggleWatchedChat` under a single `L2_SETTINGS_CONSENT` lock when `enabled === true`.
  - Add deterministic unit tests for both mid-flight `CLEAR_LOCAL_DATA("watched_chats")` and mid-flight `TOGGLE_CHAT_OPT_IN(enabled: false)`.

---

## 5. Non-Blocking Notes (Recommended Polish for Iteration 2)
- **NB1 (`src/background/service-worker.ts:133–140`)**: `chrome.contextMenus.onClicked` passes `new Date().toISOString()` (UTC `Z`, which shifts calendar day between `00:00–06:59` `Asia/Ho_Chi_Minh`) rather than local ISO with offset (unlike `content-controller.ts:47` and `ManualInputPanel.tsx:27`), and does not verify `info.frameId === undefined || info.frameId === 0` (to reject selections inside cross-origin iframes embedded on `chat.zalo.me`).
- **NB2 (`src/background/orchestrator.ts:129–135, 174–175, 189–191`)**: Wrap `SET_CONSENT(granted: false)` in `try/catch` (`this.toStorageError(err)`) so direct callers never receive unhandled storage rejections; consider guarding `recordMessageDedupe()` with `wipeGeneration` under `L2 -> L7` so a wipe occurring between `L2->L5` and `L7` cannot have a stale dedupe entry resurrected.
- **NB3 (`src/ui/options/OptionsApp.tsx:56, 110–120`, `src/ui/popup/PopupApp.tsx:103–108`)**: In `OptionsApp`, revoking consent only flips `hasGeminiKey: false` without resetting `modelInput`/`durationInput` to defaults or displaying `externalSideEffectNotice` when in-flight writes exist, and `Number.parseInt(durationInput, 10)` accepts trailing non-digits like `"60.5"` (`Number(durationInput.trim())` is stricter). In `PopupApp`, incrementing `clearEpoch` on `scope === "credentials"` and surfacing `unknownOutcomeWriteIds` notices on `history`/`factory_reset` improves UX consistency.
- **NB4 (`evaluation-request.md`)**: Reported file line counts used `split("\n").length` (`wc -l + 1`, counting the empty trailing slice after final LF, e.g., `orchestrator.ts` `195` vs. `194` lines). All files are strictly `< 200` lines under both metrics; note `orchestrator.ts` (`194` lines) has only `5` lines of headroom before the `< 200` cap, so extract helpers cleanly in Iteration 2.

---

## 6. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit` (`0` errors), 2x `vite build` (`0` warnings, deterministic `133,522`-byte IIFE `dist/content/content-entry.js` with identical SHA-256), and `vitest` (`90/90`) exit `0`; strict TS, `0` `any`, named exports only in `src/`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `init.sh` 27/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **4 / 5** | Strictly `< 200` lines and pure LF across all code/test/plan/doc files (`over200=0`, `crTotal=0`); `-1` because runtime behavior omits the SW-boot stale `Extracting` reaping documented in `docs/RELIABILITY.md:18`. |
| 4. State Management | **2 / 5** | Canonical Harness state passes `harness verify --json`, but runtime state fails to reap stale `"Extracting"` entries on SW boot (`B2`, permanently wedging fingerprints across SW restarts), commits stale `"Suggested"` items after `watched_chats` wipe or opt-out (`B3`), and has a non-atomic consent+opt-in write. |
| 5. Verification Mechanisms | **3 / 5** | All 11 mandatory commands and `90/90` tests pass, but new tests mocked `OPTIONS_SENDER` without `tab` (missing real Chrome full-tab `options_page` rejection `B1`) and lacked regression tests for SW-restart stale `Extracting` reaping (`B2`) and mid-flight `watched_chats`/opt-out cancellation (`B3`). |
| 6. Scope Control | **5 / 5** | Strictly scoped to `extension-runtime`; `npx harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | **5 / 5** | Clean V2 lifecycle and exact invariant `snapshotHash`/`fileCount`/`gitHead` binding across builds. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable `evaluations/` artifacts, strict `npx harness gate` enforcement. |
| 9. Evidence Quality | **4 / 5** | **`SPECIFIC`** — concrete file paths, all `11/11` verbatim test names, exact snapshot/git hashes, and deterministic `133,522`-byte IIFE size independently reproduced (minor `+1` trailing-LF line-count convention noted in `NB4`). |

- **Overall Average**: **`4.22 / 5.00`** | **Minimum Score**: **`2`** (`< 3`) | **Evidence Quality**: **`4 / SPECIFIC`** | **Blocking Issues**: **`3`** (`B1`–`B3`) | **Automatic FAIL Reasons**: **`0`**
- **Final Verdict**: **`FAIL`** — Return to Generator (`npx harness transition implementing`) to resolve `B1`–`B3` with regression tests (keeping every file strictly `< 200` lines with pure LF) and resubmit as `extension-runtime-iter-2`.
