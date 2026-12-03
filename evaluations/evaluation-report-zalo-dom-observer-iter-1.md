# Independent Evaluation Report — `zalo-dom-observer` (Iteration 1)

## 1. Runtime Binding & Integrity Verification
- **Feature ID**: `zalo-dom-observer` (`Zalo Web DOM Adapter & Shadow DOM Suggestion Card`)
- **Run ID**: `run-20261203191752-23b5565b`
- **Iteration**: `1` (`zalo-dom-observer-iter-1`)
- **Evaluated At**: `2026-12-03T19:40:15.828Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:f53ffe73a7b02dc1ec614d7d9346a36c219b8741994af2bec4e0a0bc6f06c55a` (`178` files — verified verbatim before and after `npm run build` via `npx harness snapshot --json`, matching handoff packet, `evaluation-request.md`, and `feature_list.json`)
- **Bound `gitHead`**: `cd10850f8d6ab5d9fcd620ad935b1ed4d015ec88` (verified verbatim via `git rev-parse HEAD`)
- **Scope & Harness Integrity**: `npx harness verify --json` (`valid: true`, `issues: []`, `activeFeatureId: "zalo-dom-observer"`, `activePhase: "awaiting_review"`); `npx harness scope-check --json` (`inScope: true`, `violations: []`, `approvedExpansions: []` across `17` checked files)
- **JSON Record**: `evaluations/evaluation-record-zalo-dom-observer-iter-1.json`
- **Verdict**: **`FAIL`** (Overall Average: `4.11 / 5.00`, Minimum Score: `2` on `verificationMechanisms`, Evidence Quality: `3 / SPECIFIC`, Blocking Issues: `5`, Automatic FAIL Triggers: `3`)

> All 11 mandatory CLI checks pass (`exit 0`), all 74 offline tests (`18` files, including all `6/6` verbatim new test names) pass, static hygiene is spotless (`over200=0`, `crTotal=0`, `0` `any`, named exports only in `src/`, `0` circular imports, `100755` executable bits), and `dist/content/content-entry.js` builds deterministically as a classic IIFE bundle (`0` ES `import`/`export`, `0` Node globals, `0` `chrome.storage`, `0` `innerHTML`/`outerHTML`/`insertAdjacentHTML`, executes cleanly in `jsdom` strictly on `https://chat.zalo.me`). However, independent code review and isolated adversarial probing reproduced **5 concrete blocking defects** (`B1`–`B5`) spanning pre-redaction 1,500-char truncation leaking boundary secrets, fail-open `sender.id === undefined` + uncaught `TypeError` on `item: null` in `content-entry.ts`, historical message leaks on 2-tick SPA chat switches and 1-message empty-chat hydrations, open Shadow DOM page-script draft tampering + unresolved `amPm` ambiguous drafts enabling Save immediately, and post-`stop()` card resurrection + stale `130,350` vs. deterministic `130,647` byte count in submission evidence.

---

## 2. Independent Verification Command Matrix

All 11 verification commands were executed freshly on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | `snapshotHash: sha256:f53ffe73a7b02dc1ec614d7d9346a36c219b8741994af2bec4e0a0bc6f06c55a`, `fileCount: 178`, `gitHead: cd10850f8d6ab5d9fcd620ad935b1ed4d015ec88` (invariant pre/post build). |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "zalo-dom-observer"`, `activePhase: "awaiting_review"`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 17 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` exited `0` with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` | `0` | `PASS` | Yes | `vite build` (v8.4.1) exited `0` (`0` warnings, `177ms`); emitted classic IIFE `dist/content/content-entry.js` (`130,647` bytes deterministically across repeated builds; `new vm.Script()` classic parse OK; `hasEsImport=false`, `hasEsExport=false`, `hasChromeStorage=false`, `hasInnerHTML=false`, `hasProcessDot=false`, `hasEval=false`). |
| 6 | `npm test` (`vitest run`) | `0` | `PASS` | Yes | Vitest v5.1.2: `18` test files passed, `74` passed / `0` failed / `0` skipped; verbose run reproduced all `6/6` new test names in `evaluation-request.md` verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 3. Static Hygiene & Code Inspection

Independently inspected `vite.config.ts`, all 7 modules in `src/content/`, both new test files, `plans/zalo-dom-observer.md`, `evaluation-request.md`, `loop-state.md`, `dist/manifest.json`, and `dist/content/content-entry.js`:

- **Line counts (strict `< 200` lines; `over200 = []`, `withCr = []`)**:
  - `vite.config.ts`: `77` lines (`0` CR, `1` Vite-required default export)
  - `src/content/dom-selectors.ts`: `152` lines (`0` CR)
  - `src/content/zalo-dom-adapter.ts`: `198` lines (`0` CR — only `1` line below cap)
  - `src/content/suggestion-queue.ts`: `169` lines (`0` CR)
  - `src/content/card-dom.ts`: `105` lines (`0` CR)
  - `src/content/suggestion-card.ts`: `184` lines (`0` CR)
  - `src/content/content-controller.ts`: `187` lines (`0` CR)
  - `src/content/content-entry.ts`: `82` lines (`0` CR)
  - `tests/zalo-dom-observer-adapter.test.ts`: `183` lines (`0` CR)
  - `tests/zalo-dom-observer-card.test.ts`: `188` lines (`0` CR)
  - `plans/zalo-dom-observer.md`: `26` lines (`0` CR); `evaluation-request.md`: `31` lines (`0` CR); `loop-state.md`: `21` lines (`0` CR)
- **Strict TS, Hygiene & Bundle**: `0` `any`, named exports only across all `src/` files, `0` circular imports across all `src/` files, `100755` executable mode on `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`. `dist/manifest.json` wires `content_scripts[0].js = ["content/content-entry.js"]` (`matches: ["https://chat.zalo.me/*"]`).
- **Verified Strengths**:
  - Classic IIFE bundle (`dist/content/content-entry.js`) parses cleanly via `new vm.Script()` with zero ES `import`/`export`, zero Node globals, zero `chrome.storage`, and zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`; executes in `jsdom` registering `onMessage` strictly on `https://chat.zalo.me` and remaining inert on `https://evil.example.com`.
  - Outbound `EXTRACT_AUTOMATIC` request passes `parseExtensionRequest` (`ExtractAutomaticRequestSchema`) strictly (`Probe 9`).
  - XSS payloads in `title` and `sourceSnippet` render strictly as text nodes via `createElement`/`textContent`, and unsafe links (`javascript:`, non-Google hosts) are stripped at both `SuggestionQueueStore` and `card-dom.ts`.

---

## 4. Blocking Issues (Must Fix Before PASS)

### B1. Pre-redaction 1,500-char slicing in `dom-selectors.ts` leaks partial secrets across the 1,500-char boundary (Rubric Auto-FAIL #7)
- **Location**: `src/content/dom-selectors.ts` (line `116`).
- **Independent Reproduction (`Probe 1`)**:
  - `extractMessageFromElement()` runs `safeSliceUtf16(rawText, MAX_CONTEXT_CHARS).trim()` **before** `prepareAutomaticExtraction()` / `buildSingleChatContextWindow()` runs mandatory redaction (which explicitly requires redaction *before* any 1,500-char slicing per `src/prefilter/context-window.ts:87`).
  - **16-digit card straddling char 1,500** (`"Mai 15h hop du an, xxx... 1234567890123456"`): `extractMessageFromElement()` sliced to `"... 12345678"`; `prepareAutomaticExtraction()` saw only 8 digits (`domRedactionCount: 0`) and emitted `"12345678"` unredacted in `EXTRACT_AUTOMATIC`. By contrast, passing the unsliced message directly to `prepareAutomaticExtraction()` redacted the full card before slicing (`directRedactionCount: 1`, `0` leaked digits).
  - **OTP straddling char 1,500** (`"... OTP 987654"`): `extractMessageFromElement()` sliced to `"... OTP 987"`; `prepareAutomaticExtraction()` returned `domRedactionCount: 0` leaking `"987"`, whereas unsliced input redacted the OTP cleanly (`directRedactionCount: 1`, `0` leaked digits).
- **Required Fix**:
  - Run mandatory `redactSensitiveText(rawText).redactedText` **before** `safeSliceUtf16(..., MAX_CONTEXT_CHARS)` inside `extractMessageFromElement()` (or do not truncate at `MAX_CONTEXT_CHARS` before redaction; redacting before slicing inside `dom-selectors.ts` also keeps `SingleChatWindowBuffer` free of raw secrets).
  - Add a regression test verifying a `> 1,500`-char DOM message with a 16-digit card number and an OTP straddling char `1,500` leaks `0` secret digits.

### B2. `content-entry.ts` crashes with `TypeError` on `item: null` and fails OPEN when `sender.id === undefined` (Rubric Auto-FAIL #5 & #7)
- **Location**: `src/content/content-entry.ts` (lines `15–36`, `58–60`).
- **Independent Reproduction (`Probe 6`, executed directly on built IIFE `dist/content/content-entry.js`)**:
  1. **Uncaught crash**: Delivering `{ type: "PUSH_SUGGESTION", item: null }` to the registered `chrome.runtime.onMessage` listener throws `TypeError: Cannot read properties of null (reading 'status')` because line `22` checks `obj.item !== undefined` without checking `obj.item !== null && typeof obj.item === "object"`.
  2. **Fail-open sender check**: Line `59` checks `if (sender.id !== undefined && sender.id !== chrome.runtime.id) return;`. Delivering a `PUSH_SUGGESTION` with `sender = {}` (`sender.id === undefined`) was **accepted** and mounted `#zss-floating-host` (`undefinedSenderAccepted: true`). It also fails to reject messages with `sender.tab !== undefined` (push messages to content scripts must originate from trusted extension contexts, not another content script).
  3. **Incomplete payload schema validation**: `isContentPushMessage()` does not validate `chatId` (`string | null`), `confidence` (`number | null`), `errorMessage` (`string | null`), `fallbackTemplateUrl` (`string | null`), or `htmlLink` (`string | null`), allowing missing/wrongly-typed fields to pass `raw is ContentPushMessage`.
- **Required Fix**:
  - Enforce fail-closed sender verification: `if (sender.id !== chrome.runtime.id || sender.tab !== undefined) return;`.
  - Validate `ContentPushMessage` strictly with a Zod schema (or full null/object + field type checks covering every `QueuedSuggestionItem` field) so `item: null`, primitives, or malformed fields return `false` cleanly without throwing.
  - Add unit tests covering `item: null`, malformed push fields, `sender.id === undefined`, wrong `sender.id`, and `sender.tab !== undefined`.

### B3. Two-tick SPA chat switch and 1-message empty-chat hydration leak historical messages as live suggestions (AC-04 & AC-07)
- **Location**: `src/content/zalo-dom-adapter.ts` (lines `127–142`, `166–196`).
- **Independent Reproduction (`Probe 2` & `Probe 3`)**:
  1. **2-tick SPA chat switch (`Probe 2`)**: User is in `chat-A` (`[a1, a2]`, timestamps `1000, 2000`). In Tick 1, React updates `data-chat-id="chat-B"` while `listEl` still momentarily renders `[a1, a2]`; `syncActiveChat(false)` seeds `[a1, a2]` (`existing.length === 2`), setting `awaitingEmptyChatHydration = false` and `lastKnownBottomEl = a2`. In Tick 2 (`15ms` later), React runs `list.replaceChildren(b-hist-1, b-hist-2)` (timestamps `3000, 4000`, newer than `chat-A`). Because `a2.isConnected` is now `false`, `awaitingEmptyChatHydration` is `false`, and `prependedNodes` is empty, **both historical Chat B messages (`b-hist-1`, `b-hist-2`) emitted `onNewMessageWindow`** (`emittedCount: 2`). The same leak also occurs if React replaces the `listEl` DOM node itself.
  2. **1-message empty-chat hydration (`Probe 3`)**: When a chat opens with an empty `listEl` (`awaitingEmptyChatHydration = true`) and hydrates a single historical message (`old-1`, timestamp `500s` in the past), line `179` (`this.awaitingEmptyChatHydration && unseen.length > 1`) evaluates `false` and emits the historical message (`emittedCount: 1`).
- **Required Fix**:
  - Detect full message-list replacement (`listEl !== this.observedListEl` or `this.lastKnownBottomEl !== null && !this.lastKnownBottomEl.isConnected` when unseen elements replace the previous list) and re-seed baseline cleanly with `0` emissions.
  - Suppress initial hydration cleanly after startup or chat switch (including a single historical message when `awaitingEmptyChatHydration` is true or within a short configurable post-switch hydration window / stale explicit timestamp check relative to chat-switch time) while still emitting genuinely newly arriving bottom messages after hydration settles.
  - Add regression tests for both 2-tick SPA chat switch (`data-chat-id` change followed by `replaceChildren` / `listEl` swap) and 1-message empty-chat historical hydration.

### B4. Open Shadow DOM permits host-page script draft tampering via untrusted `input` events, and `ambiguous` drafts with `missingFields: ["amPm"]` enable Save immediately (AC-13 & AC-19, Rubric Auto-FAIL #7)
- **Location**: `src/content/suggestion-card.ts` (lines `58`, `98–101`, `153–158`) and `src/content/card-dom.ts` (lines `36–38`).
- **Independent Reproduction (`Probe 8`)**:
  1. **Open Shadow DOM + untrusted input tampering**: Because `suggestion-card.ts:58` uses `host.attachShadow({ mode: "open" })` and `card-dom.ts:36–38` updates draft edits without checking `event.isTrusted`, host-page JS on `chat.zalo.me` accessed `document.getElementById("zss-floating-host").shadowRoot`, mutated `input[name="title"].value = "TAMPERED BY PAGE SCRIPT"`, dispatched an untrusted `new Event("input")`, and a subsequent trusted Save submitted `"TAMPERED BY PAGE SCRIPT"` (`shadowModeAccessibleFromPage: true`, `savedTitleAfterUntrustedPageTamper: "TAMPERED BY PAGE SCRIPT"`). Switching to `host.attachShadow({ mode: "closed" })` blocks page-script `host.shadowRoot` access (`host.shadowRoot === null`) while preserving `card.getShadowRoot()` for unit tests via the private field.
  2. **Unresolved `amPm` ambiguous draft enables Save**: Enqueuing a valid `EventDraft` with `status: "ambiguous"`, `startISO: "2026-12-09T08:00:00+07:00"`, `endISO: "2026-12-09T09:00:00+07:00"`, `missingFields: ["amPm"]`, `ambiguityNote: "8h sang hay 8h toi?"` rendered with **`saveBtn.disabled === false`** immediately, letting 1-click Save silently clear `missingFields: []` without user resolution of the AM/PM ambiguity.
- **Required Fix**:
  - Change `host.attachShadow({ mode: "open" })` to `host.attachShadow({ mode: "closed" })` so host-page scripts cannot traverse into `#zss-floating-host` to read or mutate inputs.
  - Keep Save `disabled` for `item.draft.status === "ambiguous"` with `missingFields.includes("amPm")` (or any remaining unresolved ambiguity) until the user explicitly confirms/edits the ambiguous time field (e.g., track per-revision user confirmation/edit of `startTime`/`endTime` or provide a trusted confirmation control).
  - Add regression tests verifying `document.getElementById(CARD_HOST_ID)?.shadowRoot === null` (closed mode) and `saveBtn.disabled === true` on `status: "ambiguous", missingFields: ["amPm"]` until user resolves it.

### B5. Post-`stop()` card resurrection, unchecked `response.data.chatId`/`draft`, and factual bundle-size discrepancy in evidence (`130,350` vs. `130,647` bytes; Rubric Auto-FAIL #3)
- **Location**: `src/content/content-controller.ts` (lines `95–101`, `137–146`), `evaluation-request.md` (line `13`), and `feature_list.json` (line `146`).
- **Independent Reproduction (`Probe 7` & deterministic build check)**:
  1. **Post-`stop()` card resurrection (`Probe 7`)**: Calling `controller.stop()` while an `EXTRACT_AUTOMATIC` request was in flight did not set a `stopped` flag or advance `chatSwitchEpoch`; when the response resolved, `handleNewMessageWindow` enqueued the suggestion (`queueSizeAfterStop: 1`) and **re-mounted `#zss-floating-host`** (`hostMountedAfterStop: true`) into the stopped document.
  2. **Unchecked reply identity/schema (`content-controller.ts:137–146`)**: `handleNewMessageWindow` does not reject replies whose `response.data.chatId` differs from `evt.chatId` (when non-null) and does not validate `response.data.draft` with `EventDraftSchema.safeParse` before enqueuing.
  3. **Factual evidence discrepancy**: Both `evaluation-request.md:13` and `feature_list.json:146` report `dist/content/content-entry.js` as `130,350` bytes (`130350` bytes), whereas independent deterministic `npm run build` (run twice: `s1 === s2 === 130647`) produces **`130,647` bytes** (`297`-byte mismatch). Per `evaluator-rubric.md` Criterion 9, factual discrepancies vs. disk artifacts cap Evidence Quality at `3` (`< 4` = Auto-FAIL #3).
- **Required Fix**:
  - Track a `running`/`stopped` (or monotonic `lifecycleEpoch`) guard in `ContentRuntimeController` so `stop()` invalidates all in-flight `handleNewMessageWindow` and `handleSave` callbacks; verify `response.data.chatId` matches `evt.chatId` (when provided) and validate `response.data.draft` with `EventDraftSchema.safeParse` before enqueuing.
  - Re-measure and report exact verbatim `dist/content/content-entry.js` byte size after final edits in Iteration 2 `evaluation-request.md` and `feature_list.json`.
  - Add a regression test for `stop()` during in-flight extraction asserting `queue.getSize() === 0` and `#zss-floating-host === null` after resolution.

---

## 5. Non-Blocking Notes (Recommended Polish for Iteration 2)
- **NB1 (`src/content/zalo-dom-adapter.ts:186–188`, `Probe 4`)**: `this.seenElements.add(el)` executes *before* `if (extracted === null) continue;`. If Zalo Web renders an empty `<div data-msg-id="m1"></div>` skeleton and inserts text on the next mutation, the message is permanently dropped (`emittedCount: 0`). Move `seenElements.add(el)` after the `extracted === null` guard.
- **NB2 (`src/content/zalo-dom-adapter.ts:162–163`, `Probe 5`)**: Checking `listEl.scrollTop < scrollable - 80` after a tall (`> 80px`) new message is appended—before Zalo's auto-scroll runs—falsely suppresses the live message (`emittedCount: 0`). Consider accounting for `el.offsetHeight` or prior near-bottom scroll state.
- **NB3 (`src/content/zalo-dom-adapter.ts:171–176`)**: `m.type === "childList" && m.nextSibling !== null` flags any message inserted before a persistent trailing non-message sibling (e.g., typing indicator / scroll anchor) as a prepend; checking whether `m.nextSibling` is/contains a seen message element avoids false suppression.
- **NB4 (`src/content/zalo-dom-adapter.ts:115–125`)**: Baseline messages seeded on initial load / chat switch are not pushed into `SingleChatWindowBuffer`, so the first follow-up reply (e.g., `"15h nha"` after an existing `"Mai họp dự án nhé"`) loses its prior schedule context (`evaluatePrefilterWindow` already safely suppresses irrelevant replies like `"ok"`).
- **NB5 (`src/content/content-controller.ts:173`, `src/content/suggestion-queue.ts:110`, file headroom)**: Only call `this.card.render()` in `handleSave` when `this.queue.update(...)` returns `true` (avoid resetting active input focus in another chat); avoid overwriting a `"saving"` item on equal `draftRevision` in `enqueue`; and keep `src/content/zalo-dom-adapter.ts` (`198` lines) strictly `< 200` lines (extract a small helper module if needed).

---

## 6. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit`, `vite build` (`0` warnings, deterministic classic IIFE `dist/content/content-entry.js`), and `vitest` (`74/74`) exit `0`; strict TS, `0` `any`, named exports only in `src/`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `ci-verify.sh` 12/0 & 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | **4 / 5** | Clean `< 200`-line plan/docs/sources with pure LF (`over200=0`, `crTotal=0`); `-1` for stale `130,350` vs. `130,647` bundle byte count in `evaluation-request.md` and `198`-line headroom in `zalo-dom-adapter.ts`. |
| 4. State Management | **3 / 5** | Canonical Harness state passes `harness verify --json`, but `ContentRuntimeController.stop()` fails to prevent post-stop card resurrection (`B5`) and `ZaloDomAdapter` loses baseline on 2-tick SPA chat switches (`B3`). |
| 5. Verification Mechanisms | **2 / 5** | All 11 mandatory commands and `6/6` new tests pass, but the test suite missed 5 concrete privacy, MV3 security, and SPA DOM defects (`B1`–`B5`) reproduced by independent adversarial probing. |
| 6. Scope Control | **5 / 5** | Strictly scoped to `zalo-dom-observer`; `npx harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | **5 / 5** | Clean V2 lifecycle and exact invariant `snapshotHash`/`fileCount`/`gitHead` binding. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable `evaluations/` artifacts, strict `npx harness gate` enforcement. |
| 9. Evidence Quality | **3 / 5** | **`SPECIFIC`**, with all file paths, `6/6` verbatim test names, and `snapshotHash`/`gitHead` reproduced, but contains a reproducible factual discrepancy (`130,350` claimed vs. deterministic `130,647` bytes on disk for `dist/content/content-entry.js` — Auto-FAIL #3). |

- **Overall Average**: **`4.11 / 5.00`** | **Minimum Score**: **`2`** (`< 3`) | **Evidence Quality**: **`3 / SPECIFIC`** (`< 4`) | **Blocking Issues**: **`5`** | **Automatic FAIL Reasons**: **`3`** (Rubric Auto-FAIL #3, #5, #7)
- **Final Verdict**: **`FAIL`** — Return to Generator (`npx harness transition implementing`) to resolve `B1`–`B5` with regression tests and resubmit as `zalo-dom-observer-iter-2`.
