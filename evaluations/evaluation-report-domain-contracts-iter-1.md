# Independent Evaluation Report — `domain-contracts` (Iteration 1)

## 1. Binding & Integrity Verification
- **featureId**: `domain-contracts` (`Shared Schemas, Typed Messaging, Lifecycle FSM & Storage Repo`)
- **runId**: `run-20261203135940-2d9b4c2e`
- **iteration**: `1` (`domain-contracts-iter-1`)
- **evaluatedAt**: `2026-12-03T14:24:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:6d1a37e44590805143421553d064eb60dfdbba188ae27d1de031fb32d4bed180` (`137` files; verified verbatim before and after build)
- **gitHead**: `36356f279df83bdd2f0dee23146940c5ccf71029` (verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "domain-contracts"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-domain-contracts-iter-1.md`
- **recordPath**: `evaluations/evaluation-record-domain-contracts-iter-1.json`

## 2. Verdict Summary
- **Verdict**: **FAIL**
- **Rubric Average**: **4.44 / 5.00** (Min Score: **2** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **4**
- **Non-Blocking Issues**: **6**
- **Automatic FAIL Triggers**: **2** (Unresolved boundary-validation/XSS security defects; unvalidated storage repository writes causing permanent store poisoning/corruption)

> Although all 11 standard CLI verification commands (`npm run check`, `npm run build`, `npm test` 35/35, `init.sh`, `audit-harness.sh`, `ci-verify.sh`, `harness verify/scope-check/bootstrap`) exited `0` and code hygiene is clean (`0` `any`, named exports only, `0` circular imports, `0` CR bytes, max file length `196` lines), independent adversarial probing of the domain contracts uncovered **4 concrete blocking defects** across schema boundary safety, XSS URL validation, storage repository anti-corruption, and fail-closed FSM/confirmation authorization.

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:6d1a37e44590805143421553d064eb60dfdbba188ae27d1de031fb32d4bed180`, `fileCount: 137`, `gitHead: 36356f279df83bdd2f0dee23146940c5ccf71029` (unchanged after build) |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: domain-contracts`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 609ms; emitted `dist/manifest.json` with origin-level `host_permissions` and standalone `dist/content/content-entry.js` (0.14 kB) |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 7 test files passed, 35/35 passed, 0 failed, 0 skipped; all 35 exact test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code & Static Hygiene Audit
- **Files inspected**: All 16 new modules under `src/domain/`, modified `src/manifest-config.ts`, `src/background/service-worker.ts`, `docs/ARCHITECTURE.md`, `docs/RELIABILITY.md`, `plans/domain-contracts.md`, `feature_list.json`, `evaluation-request.md`, `loop-state.md`, and all 7 test files under `tests/`.
- **Static invariants**:
  - `over200 = []` (max non-exempt file: `src/domain/storage-repo.ts` at 196 lines, `tools/ci-verify.sh` at 196 lines).
  - `withCR = []` (`0` CR bytes across source, tests, docs, plans, scripts).
  - `anyHits = []` (`0` uses of `any`).
  - `defaultExports = []` (named exports only in `src/` and `tests/`).
  - `cycles = []` (`0` circular imports across 21 `src/` modules).
  - `.sh` git index modes: `100755` on `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`.
- **Verified Strengths**:
  - RFC 4648 Section 10 lowercase base32hex vectors (`""`, `"f"`, `"fo"`, `"foo"`, `"foob"`, `"fooba"`, `"foobar"`, and 32-byte `0xff`) all match verbatim in `src/domain/event-id.ts`.
  - All 11 MV3 message types (`EXTRACT_AUTOMATIC`, `EXTRACT_MANUAL`, `CREATE_CALENDAR_EVENT`, `DISMISS_SUGGESTION`, `TOGGLE_CHAT_OPT_IN`, `GET_EXTENSION_STATUS`, `SET_CONSENT`, `CLEAR_LOCAL_DATA`, `AUTH_CONNECT`, `AUTH_DISCONNECT`, `TEST_GEMINI_CONNECTION`) parse cleanly through `ExtensionRequestSchema`.
  - `createInMemoryLockManager` releases locks properly when callbacks throw, serializes concurrent RMW operations cleanly under `L1..L7`, and linearizes concurrent `commitEventWriteIfGenerationMatches` + `revokeConsentAndWipe` without lost updates or torn writes.
  - `createPrivacySafeLogger` strips extra unallowlisted fields (`rawChatMessage`, `sourceSnippet`) and scrubs `AIza...`, `ya29....`, `sk-...`, `ghp_...`, and `Bearer ...` tokens.
  - `TrustedStorageBarrier` deduplicates concurrent `initialize()` calls, fails closed on `setAccessLevel` rejection, recovers on retry (including immediate retry chained on the second waiter's promise), and handles rejection cleanly in `src/background/service-worker.ts`.

## 5. Blocking Issues (Must Fix Before PASS)

### B1. Uncaught `Error` thrown inside `.safeParse()` on all 3 domain schemas and `parseExtensionRequest` (Zod v4 `.superRefine` runs on failed field refinements)
- **Locations**: `src/domain/schemas.ts` (lines 92-96, 122-131, 145-158), `src/domain/messages.ts` (lines 147-162).
- **Independent Reproduction**:
  - `ExtractionOutputSchema.safeParse({ status: "found", confidence: 0.9, missingFields: [], ambiguityNote: null, event: { title: "A", startISO: "NOT_AN_ISO", endISO: "2026-12-04T08:00:00+07:00", location: null, partialTemporal: { knownDateISO: null, knownTime24h: null, meridiemHint: null }, sourceSnippet: "x" } })` -> **throws uncaught `Error: Invalid ISO 8601 datetime with offset: NOT_AN_ISO`** instead of returning `{ success: false }`.
  - `EventDraftSchema.safeParse({ ..., startISO: "2026-12-04T07:00:00+07:00", endISO: "2026-02-29T08:00:00+07:00", ... })` -> **throws uncaught `Error: Invalid ISO 8601 datetime with offset: 2026-02-29T08:00:00+07:00`**.
  - `CompleteEventDraftSchema.safeParse({ ..., startISO: "2026-12-04T07:00:00", endISO: "2026-12-04T08:00:00+07:00", ... })` -> **throws uncaught `Error: Invalid ISO 8601 datetime with offset: 2026-12-04T07:00:00`**.
  - `parseExtensionRequest({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: "sug-1", draftRevision: 1, expectedChatId: "chat-1", draft: { title: "Họp", startISO: "2026-02-29T09:00:00+07:00", endISO: "2026-02-29T10:00:00+07:00", location: null, sourceSnippet: "họp", missingFields: [] } })` -> **throws uncaught `Error`** instead of returning `{ ok: false, error: { code: "INVALID_PAYLOAD", ... } }`.
- **Impact**: Breaks the untrusted-input boundary contract for both Gemini wire JSON (`ExtractionOutputSchema`) and MV3 message parsing (`parseExtensionRequest`), directly violating Acceptance Criterion 1.
- **Required Fix**: Guard `isValidIsoDateTimeWithOffset(startISO) && isValidIsoDateTimeWithOffset(endISO)` before invoking `computeDurationMinutes(...)` inside all three `.superRefine()` callbacks in `src/domain/schemas.ts`, and add regression tests calling `.safeParse()` and `parseExtensionRequest()` with impossible calendar dates, missing offsets, and non-ISO strings.

### B2. Unsafe URL schemes (`javascript:`, `data:`) accepted in `htmlLink` and `fallbackTemplateUrl` schemas
- **Locations**: `src/domain/lifecycle.ts` (lines 58, 83), `src/domain/storage-schemas.ts` (line 99).
- **Independent Reproduction**:
  - `CalendarWriteFailureMetaSchema.safeParse({ ..., fallbackTemplateUrl: "javascript:alert(1)" })` -> `success: true`.
  - `SuggestionRecordSchema.safeParse({ ..., htmlLink: "javascript:alert(1)" })` -> `success: true`.
  - `EventWriteEntrySchema.safeParse({ ..., htmlLink: "data:text/html,<script>alert(1)</script>" })` -> `success: true`.
- **Impact**: Allows XSS/script-scheme URLs to pass domain validation and enter persisted/UI-bound records (`htmlLink` and `fallbackTemplateUrl` are rendered as clickable links).
- **Required Fix**: Replace bare `z.string().url()` on `htmlLink` and `fallbackTemplateUrl` with a strict HTTPS URL validator (requiring `https:` protocol, zero embedded credentials, and ideally approved Google Calendar origins `https://calendar.google.com` / `https://www.google.com` with `/calendar/` path), and add negative unit tests rejecting `javascript:`, `data:`, and `http:` URLs.

### B3. Unvalidated writes in `DomainStorageRepository` allow extra fields (including raw conversation bodies) and permanently poison storage
- **Location**: `src/domain/storage-repo.ts` (lines 121-173).
- **Independent Reproduction**:
  - `commitSuggestionIfGenerationMatches(0, { ...validSuggestion, rawChatBody: "SHOULD_NOT_BE_PERSISTED" })` returned `{ committed: true }`, persisted `rawChatBody` into `zss_suggestions_v1`, and caused the next `commitSuggestionIfGenerationMatches` call to crash with a `ZodError` on `SuggestionQueueStoreSchema.parse(raw)`.
  - `commitEventWriteIfGenerationMatches(0, { ...validWrite, calendarEventId: "INVALID_UPPERCASE_ID" })` returned `{ committed: true }` and caused the next `commitEventWriteIfGenerationMatches` call to crash with a `ZodError` on `EventWriteStoreSchema.parse(raw)`.
  - `recordMessageDedupe("", "saved")` succeeded and caused the next `recordMessageDedupe("valid-fp", "saved")` call to crash with a `ZodError` on `MessageDedupeStoreSchema.parse(raw)`.
- **Impact**: Violates Acceptance Criterion 2 ("persists zero raw conversation bodies") and allows a single bad write to permanently corrupt/brick the versioned storage bucket (`zss_suggestions_v1`, `zss_event_writes_v1`, `zss_msg_dedupe_v1`).
- **Required Fix**: Validate inputs via `SuggestionRecordSchema.parse(record)`, `EventWriteEntrySchema.parse(entry)`, and `MessageDedupeEntrySchema.parse(...)` (or store schemas) before calling `session.set`/`local.set` in `DomainStorageRepository`, and add negative tests proving invalid/extra-field payloads fail before mutating storage without poisoning subsequent reads.

### B4. Fail-closed gaps in Suggestion Lifecycle FSM retries and Confirmation Authorization (`src/domain/lifecycle.ts`)
- **Location**: `src/domain/lifecycle.ts` (lines 131-138, 163-186).
- **Independent Reproduction**:
  - `transitionSuggestionRecord(failedRecordWithRetryableFalse, "Extracting", {}, 2000)` with `{ kind: "extraction", code: "CANCELLED_BY_WIPE", retryable: false }` -> **ALLOWED**.
  - `transitionSuggestionRecord(failedWriteWithRetryableFalse, "Saving", {}, 2000)` with `{ kind: "calendar_write", code: "EVENT_PREVIOUSLY_CANCELLED", retryable: false }` -> **ALLOWED**.
  - `assertConfirmationAuthorized(failedWriteWithRetryableFalse, validCtx)` -> **ALLOWED**.
  - `assertConfirmationAuthorized({ ...record, origin: "automatic", state: "Suggested", tabId: null, chatId: null }, { origin: "automatic", tabId: null, chatId: null, draftRevision: 1 })` -> **ALLOWED** (`null === null` bypass).
- **Impact**: Undermines fail-closed retry semantics (allowing retries after non-retryable wipe/cancelled-event failures) and allows `null === null` confirmation authorization when mandatory `tabId`/`chatId` bindings are missing on `automatic`/`context_menu` records.
- **Required Fix**: Require `record.failure?.retryable === true` for `Failed -> Extracting`, `Failed -> Saving`, and `assertConfirmationAuthorized` on `Failed` records; fail closed in `assertConfirmationAuthorized` when `record.origin !== "manual_input" && (record.tabId === null || ctx.tabId === null)` or `record.origin === "automatic" && (record.chatId === null || ctx.chatId === null)`; add unit tests covering these paths.

## 6. Non-Blocking Hardening Findings (Recommended for Iteration 2)
1. **`src/domain/endpoint-allowlist.ts` (lines 12-34, 50-59, 75-82)**: `isAllowedZaloPageUrl("https://chat.zalo.me/#conversation/123")` returns `false` because `parseSafeHttpsUrl` rejects all `#` fragments (Zalo Web SPAs may carry hash fragments in `sender.tab.url`). Also `assertAllowedCalendarEndpoint` permits raw backslashes (`\`, normalized to `/` by WHATWG URL) and secret query params (`?access_token=` / `?key=`); reject raw `\` and secret query param keys (`access_token`, `key`) on Calendar endpoints while keeping API fragment rejection separate from Zalo page URL checks.
2. **`src/domain/event-id.ts` (lines 73-81, 97-100)**: Pipe-delimited joining (`[...].join("|")`) causes delimiter ambiguity (`title="a|b", location="c"` and `title="a", location="b|c"` produce the identical Calendar Event ID; same for `chatId` in `buildMessageFingerprint`). Use `JSON.stringify([...])` for collision-free canonical framing.
3. **`src/domain/storage-repo.ts` (lines 140-157)**: `commitEventWriteIfGenerationMatches` persists `providerAccountId` and `authEpochId` to `chrome.storage.local` without calling `await this.barrier.ensureReady("commit-event-write")`, allowing writes to `local` if `TRUSTED_CONTEXTS` initialization failed.
4. **`src/domain/storage-locks.ts` (lines 41-52, 85-90)**: `LOCK_RANK[lock]` returns `undefined` for an unknown runtime lock name, and `undefined <= prevRank` evaluates to `false`, silently bypassing lock-order checks. Guard `rank === undefined || rank <= prevRank`.
5. **`src/domain/messages.ts` (lines 9-19), `src/domain/lifecycle.ts` (lines 57, 82, 143-153), `plans/domain-contracts.md` (line 45)**: `ExtractAutomaticRequestSchema` does not yet enforce single-chat consistency (`messages.every(m => m.chatId === chatId)`) or combined `<= 1,500` char context cap; `SuggestionRecordSchema` uses `.min(5).max(1024)` for `calendarEventId` instead of `CALENDAR_EVENT_ID_RE` and allows `Extracting -> Suggested` without a non-null `draft`; `plans/domain-contracts.md` line 45 references "all 6 deterministic offline test files" though 7 test files execute.
6. **`src/domain/storage-barrier.ts` (lines 58-63, 73-93)**: Clear `this.inFlight = null` inside `runInitialization`'s `finally` block (before the promise settles) rather than in `initialize`'s outer `finally` so retry timing never depends on microtask continuation order.

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 4 | `tsc --noEmit`, `vite build`, and 35/35 tests exit 0 with strict TS, 0 `any`, named exports, 0 cycles, `< 200` lines, pure LF; deducted 1 for `.safeParse()` throwing uncaught errors on invalid ISO inputs. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 4 | Clear, concise (`< 200` lines, pure LF), honest Rev 3.1 architecture & reliability docs; minor 6-vs-7 test file count wording nit in `plans/domain-contracts.md`. |
| 4. State Management | 5 | Canonical Harness state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` with zero corruption or stale locks. |
| 5. Verification Mechanisms | 2 | Mandatory harness/unit scripts pass, but existing tests missed 4 blocking failure/security defects uncovered by adversarial probing (Zod v4 `.safeParse()` crash, `javascript:`/`data:` URL acceptance, unvalidated repo store poisoning, non-retryable/null-binding FSM bypasses). |
| 6. Scope Control | 5 | Strictly scoped to `domain-contracts`; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean `start -> transition -> submit -> handoff` lifecycle with invariant bound `snapshotHash` (`sha256:6d1a37e44590805143421553d064eb60dfdbba188ae27d1de031fb32d4bed180`). |
| 8. Maker-Checker Loop | 5 | Sanitized fresh-context handoff followed strictly; immutable per-iteration artifacts preserved; verdict applied via `npx harness gate`. |
| 9. Evidence Quality | 5 | Concrete paths, all 35 exact test names verified verbatim, exact hashes and outputs, honest `NOT_RUN` Chrome runtime disclosure (`SPECIFIC`). |

## 8. Next Action
- Generator runs `npx harness transition implementing --json`, resolves blocking issues **B1–B4** (and optionally non-blocking items **NB1–NB6**), adds targeted regression tests covering every reproduced failure path, re-runs all mandatory verification checks, submits Iteration 2 (`domain-contracts-iter-2`), and spawns a fresh-context independent Evaluator.
