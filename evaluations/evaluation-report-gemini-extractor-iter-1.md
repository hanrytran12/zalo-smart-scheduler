# Independent Evaluation Report — `gemini-extractor` (Iteration 1)

## Runtime Binding & Integrity Verification
- **Feature ID**: `gemini-extractor` (`Gemini Structured Output Extractor & Validation Pipeline`)
- **Run ID**: `run-20261203175357-142668ce`
- **Iteration**: `1` (`gemini-extractor-iter-1`)
- **Evaluated At**: `2026-12-03T18:25:04.097Z`
- **Evaluated By**: Independent Evaluator (`evaluator`, fresh context, `makerHistoryIncluded: false`)
- **Bound `snapshotHash`**: `sha256:d5bc96525570fc7cb650bbdcd3134d64383637b66e48807af91cf374219fb9a8` (`157` files — independently matched verbatim via `npx harness snapshot --json`)
- **Bound `gitHead`**: `606e5201e74724fb261bf408bc847eee9dff95aa` (independently matched verbatim via `git rev-parse HEAD`)
- **JSON Record**: `evaluations/evaluation-record-gemini-extractor-iter-1.json`
- **Verdict**: **`PASS`** (Overall Average: `4.89 / 5.00`, Minimum Score: `4`, Evidence Quality: `5 / SPECIFIC`, Blocking Issues: `0`, Automatic FAIL Conditions: `0`)

---

## 1. Independent Verification Command Matrix

All 11 verification commands were executed freshly by the Evaluator on Windows (`pwsh` + Git Bash for `.sh` scripts):

| # | Command | Exit | Status | Mandatory | Observed Output Summary |
|---|---------|------|--------|-----------|-------------------------|
| 1 | `npx harness snapshot --json` | `0` | `PASS` | Yes | Exact match: `snapshotHash: sha256:d5bc96525570fc7cb650bbdcd3134d64383637b66e48807af91cf374219fb9a8`, `fileCount: 157`, `gitHead: 606e5201e74724fb261bf408bc847eee9dff95aa`. |
| 2 | `npx harness verify --json` | `0` | `PASS` | Yes | `valid: true`, `issues: []`, `activeFeatureId: "gemini-extractor"`, `activePhase: "awaiting_review"`. |
| 3 | `npx harness scope-check --json` | `0` | `PASS` | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` across 15 checked files. |
| 4 | `npm run check` | `0` | `PASS` | Yes | `tsc --noEmit` completed with `0` errors under strict ESM TypeScript config. |
| 5 | `npm run build` | `0` | `PASS` | Yes | `vite build` (v8.4.1) transformed 20 modules in `199ms` with `0` warnings. |
| 6 | `npx vitest run --reporter=verbose` (`npm test`) | `0` | `PASS` | Yes | Vitest v5.1.2: `13` test files passed, `56` passed / `0` failed / `0` skipped; all `7/7` new test names in `evaluation-request.md` reproduced verbatim. |
| 7 | `bash init.sh` | `0` | `PASS` | Yes | `Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0`. |
| 8 | `bash tools/audit-harness.sh .` | `0` | `PASS` | Yes | `Passed: 35 \| Failed: 0` (all 6 subsystems verified). |
| 9 | `bash tools/ci-verify.sh --static .` | `0` | `PASS` | Yes | `Passed: 12 \| Failed: 0` (`100755` executable bits, `bash -n`, pure LF, workflow YAML hygiene). |
| 10 | `bash tools/ci-verify.sh --state .` | `0` | `PASS` | Yes | `Passed: 2 \| Failed: 0` (`audit-harness.sh` and `harness verify`). |
| 11 | `npx harness bootstrap --verify-only --json` | `0` | `PASS` | Yes | `ok: true`, `pass: 27, fail: 0, skip: 1, na: 0`. |

---

## 2. Static Hygiene & Code Inspection (`src/llm/`, `tests/`, `plans/`)

Independently inspected every newly created module (`src/llm/{extractor-port.ts,prompt-builder.ts,grounding.ts,response-validator.ts,gemini-http.ts,gemini-extractor.ts}`), both new test files (`tests/gemini-extractor-validation.test.ts`, `tests/gemini-extractor-client.test.ts`), and `plans/gemini-extractor.md`:

- **Line counts (strict `< 200` lines)**:
  - `src/llm/extractor-port.ts`: 64 lines
  - `src/llm/prompt-builder.ts`: 110 lines
  - `src/llm/grounding.ts`: 60 lines
  - `src/llm/response-validator.ts`: 144 lines
  - `src/llm/gemini-http.ts`: 162 lines
  - `src/llm/gemini-extractor.ts`: 188 lines
  - `tests/gemini-extractor-validation.test.ts`: 156 lines
  - `tests/gemini-extractor-client.test.ts`: 175 lines
  - `plans/gemini-extractor.md`: 24 lines
  - Repo scan across `src/`, `tests/`, `docs/`, `plans/`: `56` files, `over200=0`, `crTotal=0` (max `src/domain/storage-repo.ts`, 193 lines).
- **Pure LF & Executable Bits**: `0` CR bytes across all 61 scanned source/test/doc/plan/script files; `git ls-files --stage` confirmed `100755` on `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`.
- **TypeScript Strictness & Module Graph**: `0` occurrences of `any`, `0` default exports (named exports only), `0` circular imports across all 33 TS/TSX files under `src/`.
- **Provider & Domain Boundary Alignment**: `LlmExtractor` port in `src/llm/extractor-port.ts` is provider-agnostic; `GeminiExtractor` delegates endpoint validation to `assertAllowedGeminiEndpoint` (`src/domain/endpoint-allowlist.ts`) and normalization to `ExtractionOutputSchema` + `normalizeExtractionToDraft` (`src/domain/schemas.ts`, `src/domain/draft-normalizer.ts`).

---

## 3. Acceptance Criteria Verification

1. **AC-1 (`Relative Vietnamese date/time and multi-message rescheduling payloads normalize cleanly and apply configurable defaultDurationMinutes when found endISO is null`) — VERIFIED**:
   - `buildExtractionSystemInstruction()` (`src/llm/prompt-builder.ts:50-63`) encodes relative Vietnamese date/time rules using `referenceTimeISO` and `timezone`, multi-message rescheduling precedence, and `status='found', endISO=null, missingFields=[]`.
   - `validateAndNormalizeGeminiPayload()` (`src/llm/response-validator.ts:84-144`) runs `ExtractionOutputSchema.safeParse` -> `normalizeExtractionToDraft(raw, defaultDurationMinutes)` -> `EventDraftSchema.parse`, preserving timezone offset (including midnight rollover) and explicit `endISO` when provided.
2. **AC-2 (`Ambiguous responses preserve known partialTemporal fields and missingFields without forcing guessed timestamps`) — VERIFIED**:
   - System instruction Rule 4 forbids timestamp guessing and directs `partialTemporal` + `missingFields` preservation.
   - `validateAndNormalizeGeminiPayload()` + `normalizeExtractionToDraft()` preserve `startISO: null`, `endISO: null`, `partialTemporal.{knownDateISO,knownTime24h,meridiemHint}`, `missingFields`, and `ambiguityNote` verbatim.
3. **AC-3 (`Stage 2 validates temporal bounds and heuristic sourceSnippet grounding (flagging UNGROUNDED_OUTPUT without claiming factual correctness) and caps total HTTP attempts at <= 2 with 0 retries on 400/401/403/429/MAX_TOKENS`) — VERIFIED**:
   - `validateFinishReason()` runs prior to JSON parsing (`STOP` ok; `MAX_TOKENS` -> `TRUNCATED_OUTPUT`, `0` retries; other non-STOP / missing -> `PROVIDER_ERROR`, `0` retries; `promptFeedback.blockReason` -> `PROVIDER_ERROR`, `0` retries).
   - `collectTemporalBoundErrors()` enforces `[refYear - 1 .. refYear + 5]` across `startISO`, `endISO`, and `partialTemporal.knownDateISO`; `EventDraftSchema` enforces `5..1440` min duration.
   - `computeSourceGroundingScore()` (`src/llm/grounding.ts:24-60`) computes multiset token overlap (`>= 0.7`, Vietnamese `đ`/`Đ` + NFD folding, prototype-safe `Map`) and explicitly documents in lines `20-22` that it is a heuristic friction check, not a factual correctness guarantee; `< 0.7` flags `UNGROUNDED_OUTPUT`.
   - `GeminiExtractor.extract()` enforces `MAX_EXTRACTION_HTTP_ATTEMPTS = 2` non-additively across transient and repair retries, clamps `attemptTimeoutMs <= 10_000` and `wallClockBudgetMs <= 18_000`, accounts every attempt including retries and `testConnection()` via `rateLimiter.consumeAttempt()`, sends API key strictly via `x-goog-api-key` header with zero query params and zero secret leakage in error messages, and executes `0` retries on `400`, `401`, `403`, all `4xx`, `429`, `MAX_TOKENS`, `SAFETY`, `blockReason`, caller abort, and invalid config/input.

---

## 4. Independent Adversarial Probes (Isolated Temp Compilation)

Compiled `src/llm/*.ts` and `src/domain/*.ts` into an isolated OS temp directory (zero mutation to repository files) and executed 9 adversarial probe suites (`9/9` passed):
1. **Prompt-injection & delimiter escape**: Verified `</untrusted_chat_messages>`, `&lt;`, `<system>`, `</previous_invalid_json>`, and `</validation_errors>` are escaped in both initial and repair prompts (`1` outer wrapper pair each) and all nested objects in `GEMINI_RESPONSE_JSON_SCHEMA` set `additionalProperties: false`.
2. **Malicious model IDs & empty API keys**: Verified `""`, `"   "`, `"../evil"`, `"gemini..flash"`, `"gemini-2.5-flash?key=x"`, `"gemini-2.5-flash#a"`, `"gemini/flash"`, `"gemini\\flash"`, `"gemini%2fflash"`, and 65-char model IDs all fail upfront with `0` HTTP calls and `0` `rateLimiter` calls.
3. **Invalid request parameters**: Verified empty/whitespace messages, impossible dates (`2026-02-30`), missing timezone offset, empty timezone, out-of-range/fractional `defaultDurationMinutes` (`14`, `481`, `60.5`), and out-of-range/`NaN` `confidenceThreshold` fail upfront with `SCHEMA_INVALID`, `0` HTTP calls, and `0` `rateLimiter` calls.
4. **Non-additive `<= 2` retry budget & repair prompt**: Confirmed grounding-repair attempt 2 includes `<validation_errors>` + `<previous_invalid_json>`, and mixed failure sequences (`SCHEMA_INVALID` -> `503`; `500` -> `502`) stop strictly at `2` attempts (`attemptsUsed: 2`, never `3`).
5. **Wall-clock clamping & backoff-sleep abort**: Confirmed oversized timeout/wall-clock configs (`999_999ms`) clamp to `10s`/`18s`, remaining wall-clock `<= delay + 50ms` skips attempt 2 (`attemptsUsed: 1`), and caller abort during a `5000ms` backoff sleep cancels promptly (`< 1000ms`) with `CANCELLED_BY_WIPE`, `1` HTTP call, and `1` `rateLimiter` call.
6. **Real timer timeout & mid-flight abort**: Confirmed real `setTimeout` abort fires `TIMEOUT` (`<= 2` attempts) and mid-flight caller abort fires `CANCELLED_BY_WIPE` with `0` retries.
7. **Diagnostic probe — abort/timeout during `response.json()` body read**: Confirmed inner `try/catch` in `src/llm/gemini-http.ts:143-148` catches body-read `AbortError` as `{ ok: false, kind: "http_error", httpStatus: 200, message: "Gemini API returned non-JSON response envelope" }` (logged as non-blocking `NB1`).
8. **Stage 2 boundary matrix**: Confirmed midnight rollover (`2026-12-31T23:30:00+07:00` + `60m` -> `2027-01-01T00:30:00+07:00`), exact year boundaries (`2025` pass, `2024` fail, `2031` rollover to `2032` fail, ambiguous `knownDateISO: "2032-01-01"` fail), duration boundaries (`2m` fail, `48h` fail), confidence threshold boundary (`0.64` -> `belowThreshold: true`, `0.65` -> `false`), `not_found`, Vietnamese `đ`/`Đ` diacritic grounding, prototype-key safety (`"constructor toString __proto__"` -> `0`), punctuation-only (`"!!!"` -> `0`), and multiset anti-gaming (`"hop hop hop"` vs `["họp"]` -> `0.33`).
9. **`testConnection()` matrix**: Confirmed `x-goog-api-key` header only, zero query params, `rateLimiter` accounting, `INVALID_CONFIG`, `RATE_LIMITED`, `AUTH_FAILED` (`403`), abort handling, `0` retries, and zero API-key leakage.

---

## 5. Rubric Scoring

| Criterion | Score | Rationale |
|-----------|-------|-----------|
| 1. Build & Compile | **5 / 5** | `tsc --noEmit`, `vite build` (0 warnings), `vitest` (56/56) pass; strict TS, named exports only, `0` `any`, `0` circular imports. |
| 2. Harness Completeness | **5 / 5** | All 6 subsystems and V2 runtime boundaries intact (`audit-harness.sh` 35/0, `bootstrap --verify-only` 27/0, `harness verify` valid). |
| 3. Documentation Quality | **5 / 5** | Concise `< 200` line plan/request/docs, pure LF, explicit heuristic grounding disclaimer, honest offline/mock limitation disclosure. |
| 4. State Management | **5 / 5** | Canonical state and projections pass `harness verify` and `ci-verify.sh --state` with zero corruption or overwritten evaluations. |
| 5. Verification Mechanisms | **4 / 5** | All 11 mandatory checks and 9 adversarial probes pass; minor non-blocking gaps in `response.json()` abort/timeout classification (`NB1`) and unit-test coverage of timer/sleep-abort/duration/`not_found` branches (`NB4`). |
| 6. Scope Control | **5 / 5** | Strictly scoped to `gemini-extractor`; `harness scope-check --json` reports `inScope: true`, `0` violations. |
| 7. Session Lifecycle | **5 / 5** | Clean lifecycle with exact invariant `snapshotHash`, `fileCount`, and `gitHead` binding across handoff and disk. |
| 8. Maker-Checker Loop | **5 / 5** | Fresh-context Evaluator isolation, sanitized handoff packet, immutable artifacts, strict V2 `harness gate` enforcement. |
| 9. Evidence Quality | **5 / 5** | **`SPECIFIC`** — 100% of file paths, 7/7 verbatim Vitest test names, hashes, counts, and hygiene claims independently reproduced. |

- **Overall Average**: **`4.89 / 5.00`** (`>= 4.00`) | **Minimum Score**: **`4`** (`>= 3`) | **Automatic FAIL Conditions**: **`0`**

---

## 6. Issues

### Blocking Issues
- None (`0`).

### Non-Blocking Notes (Optional Follow-Up Hardening)
- **NB1 (`src/llm/gemini-http.ts:143-148`)**: The inner `try { json = await response.json(); } catch` returns `kind: "http_error", httpStatus: 200` even if `response.json()` rejected due to `req.signal?.aborted` or `timedOut === true` while streaming the response body; re-throwing (or checking `req.signal?.aborted` / `timedOut` inside the inner catch) preserves exact `aborted` (`CANCELLED_BY_WIPE`) / `timeout` (`TIMEOUT`) classification on attempt 2 and `testConnection()`.
- **NB2 (`src/llm/gemini-http.ts:104, 112`)**: `parseGeminiEnvelope()` concatenates all parts with string `text` without skipping `p.thought === true` parts (relevant if thinking summaries are ever enabled on Gemini 2.5+), and checks `typeof pf.blockReason === "string"` without guarding `pf.blockReason.length > 0`.
- **NB3 (`src/llm/gemini-http.ts:64-66, 134-139` & `src/llm/gemini-extractor.ts:66-69`)**: Consider setting `redirect: "error"` on `fetchFn` as defense-in-depth against redirects forwarding `x-goog-api-key`, guarding numeric config clamps in `GeminiExtractor` with `Number.isFinite(...)` so `NaN` falls back to defaults, and rejecting newline characters in `request.timezone` inside `validateExtractionRequest()`.
- **NB4 (`tests/gemini-extractor-validation.test.ts`, `tests/gemini-extractor-client.test.ts`)**: Consider adding dedicated unit tests for real-timer timeout abort, abort during retry backoff sleep, wall-clock budget skipping attempt 2, `not_found` + low-confidence `belowThreshold: true` pass-through, `< 5m` / `> 24h` duration rejection, and `testConnection()` `429`/`TIMEOUT`/`RATE_LIMITED`/`INVALID_CONFIG` branches.
