# Independent Evaluation Report — `local-prefilter` (Iteration 1)

## 1. Binding & Integrity Verification
- **featureId**: `local-prefilter` (`Vietnamese Pre-Filter, Mandatory Redactor & Context Window`)
- **runId**: `run-20261203152032-4bf02ba1`
- **iteration**: `1` (`local-prefilter-iter-1`)
- **evaluatedAt**: `2026-12-03T15:44:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:321accd6a2cfefdc7e2029bc1008e3f19dbe6103ae8f17f4e989e4044de49d70` (`147` files; independently verified verbatim via `npx harness snapshot --json`)
- **gitHead**: `7b189c8a86b3c0110a3e5075eab6ce632a66b990` (independently verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "local-prefilter"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-local-prefilter-iter-1.md`
- **recordPath**: `evaluations/evaluation-record-local-prefilter-iter-1.json`

## 2. Verdict Summary
- **Verdict**: **FAIL**
- **Rubric Average**: **4.67 / 5.00** (Min Score: **2** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **4** (`B1`, `B2`, `B3`, `B4`)
- **Non-Blocking Issues**: **4** (`NB1`, `NB2`, `NB3`, `NB4`)
- **Automatic FAIL Triggers**: **1** (Rubric Auto-FAIL #7: Unresolved critical security issue — secret leakage in mandatory redactor and `SingleChatWindowBuffer` 1,500-char boundary truncation)

> Although all 11 standard verification commands (`npm run check`, `npm run build`, `npm test` 49/49, `init.sh`, `audit-harness.sh`, `ci-verify.sh`, `harness verify/scope-check/bootstrap`) exited `0`, static hygiene is clean (`0` `any`, named exports only, `0` circular imports, `0` CR bytes, `< 200` lines across all source/test/doc/plan/script files), and execution latency is ~`0.10ms/msg` (well under the `< 10ms` target), independent adversarial probing uncovered **4 blocking defects**: high-frequency Vietnamese redactor bypasses leaking account/card numbers, credentials, OTPs, and space-separated tokens (**B1**); a 1,500-char boundary secret leak when `SingleChatWindowBuffer` feeds `prepareAutomaticExtraction` (**B2**); missing core Vietnamese relative-date phrases (`sáng/trưa/chiều/tối nay`), dropped 2-char clock follow-ups (`"9h"`), and a bypassed past-only guard (**B3**); and silent message drops in `prepareAutomaticExtraction` for whitespace-only `sourceMessageId` (**B4**).

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:321accd6a2cfefdc7e2029bc1008e3f19dbe6103ae8f17f4e989e4044de49d70`, `fileCount: 147`, `gitHead: 7b189c8a86b3c0110a3e5075eab6ce632a66b990` |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: local-prefilter`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 715ms |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 11 test files passed, 49/49 passed, 0 failed, 0 skipped; all 9 new test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code & Static Hygiene Audit
- **Files inspected**: `src/prefilter/text-normalize.ts` (23 lines), `src/prefilter/redactor.ts` (171 lines), `src/prefilter/intent-filter.ts` (122 lines), `src/prefilter/context-window.ts` (178 lines), `src/prefilter/pipeline.ts` (174 lines), `tests/local-prefilter-intent.test.ts` (86 lines), `tests/local-prefilter-redactor.test.ts` (90 lines), `tests/local-prefilter-window-and-pipeline.test.ts` (112 lines), `plans/local-prefilter.md` (24 lines), `evaluation-request.md` (48 lines), `feature_list.json`, `loop-state.md`, and `docs/{ARCHITECTURE,PRODUCT,RELIABILITY}.md`.
- **Static invariants**:
  - `over200 = []` across 53 checked files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root docs); across `src/, tests/, docs/, plans/` exactly 46 files checked with max `src/domain/storage-repo.ts` at 194 lines (reproducing Maker's claim verbatim); max overall `tools/ci-verify.sh` at 197 lines.
  - `crFiles = []` (`0` CR bytes across all inspected files).
  - `anyHits = []` (`0` uses of `any`).
  - `defaultExports = []` (named exports only).
  - `cycles = []` (`0` circular imports across 26 `src/` TypeScript files).
  - `.sh` git index modes: `100755` on `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`.
- **Verified Strengths**:
  - Always-on redactor exposes zero disable/opt-out flag and runs across `automatic`, `context_menu`, and `manual_input`.
  - NFKC normalization cleanly masks fullwidth OTP digits (`"OTP: ４８２９１０"` -> `"OTP: [REDACTED_OTP]"`) and canonical NFD Vietnamese credentials (`"mật khẩu: Pass@2026".normalize("NFD")` -> `"mật khẩu: [REDACTED_CREDENTIAL]"`).
  - Zero false positives on ISO timestamps (`2026-12-15T07:00:00+07:00`, `2026-12-15 07:00`), dates (`15/12/2026`, `15-12-2026`), room numbers (`phòng 302`), prices (`1500000`), and normal Vietnamese words (`mk đi họp`, `pass môn`, `pin điện thoại`).
  - Cross-chat mixing fails closed with `CrossChatMixingError` across both `buildSingleChatContextWindow` and `prepareAutomaticExtraction`.
  - Latency benchmark (1,000 iterations of `redactSensitiveText` + `evaluateVietnameseIntent`): `103.10ms` total (`~0.103ms/message`, well under the `< 10ms` non-functional target).

## 5. Blocking Issues (Must Fix Before PASS)

### B1. Critical Secret-Leakage Bypasses in Mandatory Redactor (`src/prefilter/redactor.ts`, `src/prefilter/text-normalize.ts`)
- **Locations**: `src/prefilter/redactor.ts` (lines 22–39), `src/prefilter/text-normalize.ts` (line 1).
- **Independent Reproductions (via Vite SSR probe against `src/prefilter/redactor.ts`)**:
  1. **Account/card numbers adjacent to `:` or `-` (`lines 37–39`)**: Negative lookbehind/lookahead `(?<![\dA-Za-z_:-])` / `(?![\dA-Za-z_:-])` skips common Vietnamese bank transfer formats:
     - `redactSensitiveText("STK:123456789012 chuyển gấp")` -> `"STK:123456789012 chuyển gấp"` (`redactionCount: 0`, full 12-digit account leaked).
     - `redactSensitiveText("Thẻ:4111-2222-3333-4444")` -> `"Thẻ:4111-2222-3333-4444"` (`redactionCount: 0`, full 16-digit card leaked).
     - `redactSensitiveText("STK:0123 456 789")` -> `"STK:0123 456 789"` (`redactionCount: 0`, full 10-digit account leaked).
     - `redactSensitiveText("STK:1903 4567 8901 23")` -> `"STK:1903 [REDACTED_ACCOUNT]"` (first 4 digits `1903` leaked).
     - `redactSensitiveText("19034567890123-TCB")` and `redactSensitiveText("VCB-123456789012")` -> unchanged (`redactionCount: 0`, full accounts leaked).
  2. **`"là:"` / `"la:"` combined separator bug (`lines 23, 26, 33`)**: Alternation `(?:[:=]|(?:\s+(?:là|la)))` treats `:` after `là` as the secret value (or fails to match), leaking the actual secret verbatim:
     - `redactSensitiveText("mật khẩu là: Pass@2026")` -> `"mật khẩu là[REDACTED_CREDENTIAL] Pass@2026"` (**leaks `Pass@2026`**).
     - `redactSensitiveText("mk là: Secret99")` -> `"mk là[REDACTED_CREDENTIAL] Secret99"` (**leaks `Secret99`**).
     - `redactSensitiveText("pass là: MyPass99")` -> `"pass là[REDACTED_CREDENTIAL] MyPass99"` (**leaks `MyPass99`**).
     - `redactSensitiveText("token là: MyTok9999")` -> `"token là: MyTok9999"` (`redactionCount: 0`, **leaks `MyTok9999`**).
     - `redactSensitiveText("Mã OTP là: 482910")` -> `"Mã OTP là: 482910"` (`redactionCount: 0`, **leaks `482910`**).
  3. **Direct credential qualifiers eaten instead of secrets (`line 28`) & space-separated explicit token labels (`line 23`)**:
     - `redactSensitiveText("mật khẩu wifi 12345678")` -> `"mật khẩu [REDACTED_CREDENTIAL] 12345678"` (redacts `"wifi"`, **leaks `12345678`**).
     - `redactSensitiveText("mật khẩu đăng nhập Admin@123")` -> `"mật khẩu [REDACTED_CREDENTIAL] nhập Admin@123"` (**leaks `Admin@123`**).
     - `redactSensitiveText("mật khẩu mới Secret2026")` -> `"mật khẩu [REDACTED_CREDENTIAL] Secret2026"` (**leaks `Secret2026`**).
     - `redactSensitiveText("mật khẩu của em là Pass@2026")` -> `"mật khẩu [REDACTED_CREDENTIAL] em là Pass@2026"` (**leaks `Pass@2026`**).
     - `redactSensitiveText("mã pin thẻ 4829")` -> `"mã pin [REDACTED_CREDENTIAL] 4829"` (**leaks `4829`**).
     - `redactSensitiveText("pass wifi HomeWifi88")`, `redactSensitiveText("pass Admin@123")`, `redactSensitiveText("PIN 4829")` -> unchanged (`redactionCount: 0`).
     - `redactSensitiveText("API key: MySecretKey123")`, `redactSensitiveText("secret key: MySecretKey123")`, `redactSensitiveText("client secret: ClientSec999")` -> unchanged (`redactionCount: 0`, because `EXPLICIT_TOKEN_RE` only allows `[_-]?`, not `\s`).
  4. **Invisible Unicode format-character bypass (`src/prefilter/text-normalize.ts` line 1)**:
     `ZERO_WIDTH_RE` only strips `[\u200B-\u200D\uFEFF]`, missing soft hyphen `\u00AD`, Word Joiner `\u2060`, and bidi invisible marks (`\u200E-\u200F`, `\u202A-\u202E`):
     - `redactSensitiveText("O\u00ADTP: 482910")` -> unchanged (`redactionCount: 0`, leaks `482910`).
     - `redactSensitiveText("O\u2060TP: 482910")` -> unchanged (`redactionCount: 0`, leaks `482910`).
     - `redactSensitiveText("1234\u00AD5678\u00AD9012")` -> unchanged (`redactionCount: 0`, leaks account digits).
- **Impact**: Directly violates Acceptance Criterion 2 and triggers Rubric Automatic FAIL #7 (secret leakage in mandatory redactor).
- **Required Fix**:
  - Allow account/card matching after `:` and `-` (while preserving ISO timestamps and 8-digit dates, which already fail the 9–19 digit check or match explicit ISO date/time boundaries cleanly).
  - Support combined `(?:\s+(?:là|la|is)(?![\p{L}\p{N}_]))?\s*[:=]?` separators cleanly across `EXPLICIT_TOKEN_RE`, `CREDENTIAL_SEP_RE`, and `OTP_FORWARD_RE` without capturing `:`/`=` as the secret value.
  - Allow optional qualifier/possessive phrases (e.g., `wifi`, `đăng nhập`, `mới`, `cũ`, `thẻ`, `của mình/bạn/em/anh`) in `CREDENTIAL_DIRECT_RE` and `CREDENTIAL_SEP_RE`, support direct secret-like values after `pass`/`pin` (e.g., `pass wifi HomeWifi88`, `pass Admin@123`, `PIN 4829`) while continuing to preserve `"mk đi họp"`, `"pass môn"`, and `"pin điện thoại"`.
  - Allow whitespace `[\s_-]?` in `EXPLICIT_TOKEN_RE` (`API key:`, `secret key:`, `client secret:`).
  - Expand `ZERO_WIDTH_RE` in `src/prefilter/text-normalize.ts` to strip `\u00AD`, `\u2060`, and invisible bidi control chars (`\u200E-\u200F`, `\u202A-\u202E`, `\u2061-\u2064`).
  - Add targeted unit tests covering every reproduced leak and false-positive guard.

### B2. 1,500-Char Boundary Secret Leak When Using `SingleChatWindowBuffer` (`src/prefilter/context-window.ts`, `src/prefilter/pipeline.ts`)
- **Locations**: `src/prefilter/context-window.ts` (lines 102–108, 146–163), `src/prefilter/pipeline.ts` (lines 88–93).
- **Independent Reproduction**:
  `SingleChatWindowBuffer.push()` invokes `buildSingleChatContextWindow()`, which slices oversized raw messages at `MAX_CONTEXT_CHARS = 1500` **prior to redaction**. When a caller feeds `buffer.getWindow(chatId).messages` into `prepareAutomaticExtraction`, secrets straddling index 1,500 are severed into unmatchable fragments and leak verbatim:
  - `buf1.push({ chatId: "c1", text: "a".repeat(1470) + " mai 7h họp AIzaSyBoundaryLeakTest1234567890abcd", timestampMs: 1000 })` -> `prepareAutomaticExtraction` returns `shouldExtract: true`, `redactionCount: 0`, tail: `"...mai 7h họp AIzaSyBoundaryLeak"` (**partial Google API key leaked**).
  - `buf2.push({ chatId: "c2", text: "a".repeat(1480) + " mai 7h họp 123456789012", timestampMs: 1000 })` -> `prepareAutomaticExtraction` returns `shouldExtract: true`, `redactionCount: 0`, tail: `"...mai 7h họp 12345678"` (**8 digits of 12-digit account leaked**).
  - `buf3.push({ chatId: "c3", text: "a".repeat(1470) + " mai 7h họp nhé 482910 là mã OTP", timestampMs: 1000 })` -> `prepareAutomaticExtraction` returns `shouldExtract: true`, `redactionCount: 0`, tail: `"...mai 7h họp nhé 482910 là mã O"` (**full 6-digit OTP `482910` leaked**).
- **Impact**: Breaks the mandatory redaction invariant on the primary stateful `automatic` buffering API exported for `zalo-dom-observer` and `extension-runtime`, and keeps unredacted secrets in memory inside `SingleChatWindowBuffer`. Triggers Rubric Automatic FAIL #7.
- **Required Fix**: Redact messages unconditionally BEFORE any `MAX_CONTEXT_CHARS` truncation inside `buildSingleChatContextWindow` / `SingleChatWindowBuffer.push()` (preserving accurate redaction metadata without double-counting when `prepareAutomaticExtraction` runs) so raw unredacted messages are never truncated at index 1,500 or stored unredacted in `SingleChatWindowBuffer`. Add regression tests covering `SingleChatWindowBuffer -> prepareAutomaticExtraction` boundary tokens, account numbers, and reverse OTPs.

### B3. Vietnamese Intent Filter Misses `sáng/trưa/chiều/tối nay`, Drops 2-Char Clock Replies (`"9h"`), and Bypasses Past-Only Guard (`src/prefilter/intent-filter.ts`)
- **Location**: `src/prefilter/intent-filter.ts` (lines 15–16, 65–67, 75–77, 98–107).
- **Independent Reproductions**:
  1. **Missing `sáng/trưa/chiều/tối nay` in `RELATIVE_DATE_RE` (`line 16`)**: `RELATIVE_DATE_RE` includes `sáng/trưa/chiều/tối mai` and `hôm nay` but omits `sáng/trưa/chiều/tối nay` (and `đêm nay`), causing everyday Vietnamese scheduling/rescheduling messages to fail with `shouldExtract: false`:
     - `"chiều nay họp nhé"` -> `false` (`INSUFFICIENT_SCHEDULE_SIGNALS`, `signals: ["part_of_day", "event_action"]`)
     - `"tối nay đi ăn nhé"` -> `false`
     - `"sáng nay gặp khách nhé"` -> `false`
     - `"trưa nay ăn trưa không"` -> `false`
     - `"chieu nay hop team nha"` -> `false`
     - `"toi nay an toi nhe"` -> `false`
     - `"dời sang chiều nay đi"` -> `false` (`signals: ["part_of_day", "reschedule"]`)
  2. **2-char single-digit clock replies rejected as `TOO_SHORT` (`line 65`)**:
     - `evaluatePrefilterWindow([{ chatId: "c1", text: "mai họp lúc mấy giờ?", timestampMs: 1000 }, { chatId: "c1", text: "9h", timestampMs: 2000 }])` -> **`shouldExtract: false` (`TOO_SHORT`, `signals: []`)**, whereas `"10h"` returns `true` (`FOLLOW_UP_TIME_OR_RESCHEDULE`).
  3. **Past-only guard defeated on past meetings (`line 75`)**:
     `if (PAST_ONLY_RE.test(text) && !hasDate && !hasReschedule && !(hasClock && hasAction))` bypasses `PAST_TENSE_ONLY` whenever both clock and action appear, even with zero future date or reschedule cue:
     - `"hôm qua 7h họp xong rồi"` -> `shouldExtract: true` (`CLOCK_AND_CONTEXT`)
     - `"tuần trước 9h gặp khách hàng rồi"` -> `shouldExtract: true` (`CLOCK_AND_CONTEXT`)
     - `"hôm qua 15h đi ăn rồi"` -> `shouldExtract: true` (`CLOCK_AND_CONTEXT`)
- **Impact**: Violates Acceptance Criterion 1 (drops core Vietnamese relative-date scheduling/rescheduling cues and short clock follow-ups while triggering unnecessary LLM calls on past-only meeting recaps).
- **Required Fix**:
  - Add `sáng/trưa/chiều/tối/đêm nay` (diacritic & ASCII) to `RELATIVE_DATE_RE` (preserving `shouldExtract: false` for bare weather/casual statements like `"chiều nay nắng quá"` and `"tối nay mưa to"` which lack `event_action`/`clock_time`/`reschedule`).
  - Extract signals (or permit `CLOCK_TIME_RE` matches like `"7h"`, `"8g"`, `"9h"`) before applying the `text.length < 3` early exit, so `evaluatePrefilterWindow` recognizes 2-char clock follow-ups while keeping standalone `"9h"` -> `shouldExtract: false`.
  - Remove the `!(hasClock && hasAction)` bypass from line 75 so messages anchored solely by `PAST_ONLY_RE` (without any future `hasDate` or `hasReschedule`) return `shouldExtract: false` (`PAST_TENSE_ONLY`).
  - Add unit tests covering all three categories.

### B4. Whitespace-Only `sourceMessageId` Causes Silent Message Loss in `prepareAutomaticExtraction` (`src/prefilter/context-window.ts`, `src/prefilter/pipeline.ts`)
- **Locations**: `src/prefilter/context-window.ts` (lines 51–69), `src/prefilter/pipeline.ts` (line 89).
- **Independent Reproduction**:
  `prepareAutomaticExtraction` calls `dedupeByStableIdKeepLatest(nonEmpty)` before `normalizeMessage` trims `sourceMessageId`. Because `dedupeByStableIdKeepLatest` checks `msg.sourceMessageId !== undefined` without trimming, two distinct messages carrying `sourceMessageId: "   "` collide and silently drop the earlier message (diverging from `buildSingleChatContextWindow` which retains both):
  - `buildSingleChatContextWindow("c4", [{ sourceMessageId: "   ", chatId: "c4", text: "mai 7h họp nhé", timestampMs: 1000 }, { sourceMessageId: "   ", chatId: "c4", text: "thôi 8h30 đi", timestampMs: 2000 }])` -> `messages.length === 2`.
  - `prepareAutomaticExtraction({ chatId: "c4", messages: [same two messages] })` -> drops `"mai 7h họp nhé"` and returns **`shouldExtract: false` (`INSUFFICIENT_SCHEDULE_SIGNALS`)**!
- **Impact**: Silently breaks multi-message context windows and deduplication consistency when DOM capture produces blank or padded `sourceMessageId` values (e.g., `" id-1 "` vs `"id-1"`).
- **Required Fix**: Trim `msg.sourceMessageId` inside `dedupeByStableIdKeepLatest` and ignore empty trimmed strings (`trimmed.length === 0`), matching `normalizeMessage` and `buildStableMessageIdentity`, with a unit test covering whitespace-only and padded `sourceMessageId` inputs.

## 6. Non-Blocking Findings (Optional Hardening for Iteration 2)
1. **NB1 (`src/prefilter/redactor.ts` line 33)**: Spaced or hyphenated 6-digit OTPs (`"Mã OTP: 482 910"`, `"OTP: 482-910"`) are common in Vietnamese bank notifications and currently bypass `OTP_FORWARD_RE`. Consider matching `(?:\d{4,8}|\d{3}[ -]\d{3})(?!\d)`.
2. **NB2 (`src/prefilter/intent-filter.ts` lines 31, 103–105)**: Multi-message date-only follow-ups (e.g., `["tuần này họp nhé", "thứ 5 đi"]`) and southern Vietnamese `"chuyển qua ..."` rescheduling phrasing currently return `shouldExtract: false`. Consider adding `chuyển qua` / `chuyen qua` to `RESCHEDULE_RE` and optionally allowing `date_cue` follow-ups when prior messages contain scheduling context.
3. **NB3 (`src/prefilter/redactor.ts` lines 18, 21)**: `JWT_RE` and `PROVIDER_TOKEN_RE` end with `\b`, which leaves a trailing hyphen unredacted when a Base64URL token terminates in `-` (e.g. `AIzaSy...- ok` -> `[REDACTED_TOKEN]- ok`; the secret body is masked, only the trailing `-` remains). Using `(?![A-Za-z0-9_-])` is cleaner.
4. **NB4 (`src/prefilter/context-window.ts` lines 103, 154)**: `SingleChatWindowBuffer.push()` inserts an empty `[]` bucket when a whitespace-only message is pushed for an unseen `chatId` (consuming one of `MAX_TRACKED_CHATS = 100` LRU slots), and `.slice(0, MAX_CONTEXT_CHARS)` can split a UTF-16 surrogate pair (emoji) at index `1499`.

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build`, and 49/49 tests exit 0 with strict TS, 0 `any`, named exports only, 0 circular imports across 26 `src/` files. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | `plans/local-prefilter.md`, `evaluation-request.md`, `docs/*.md`, and all source/test/script files are `< 200` lines, pure LF, clear, and honest about offline scope. |
| 4. State Management | 5 | Canonical state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` cleanly with zero corruption. |
| 5. Verification Mechanisms | 2 | All 11 harness/test scripts pass and latency is ~`0.10ms/msg`, but test suites missed 4 blocking security/correctness defects uncovered by adversarial probing (redactor secret leaks on `STK:`, `"là:"`, direct qualifiers, `API key:`, `\u00AD`/`\u2060`; `SingleChatWindowBuffer` 1,500-char boundary secret leaks; missing `sáng/trưa/chiều/tối nay`, 2-char `"9h"` follow-ups, and bypassed past-only guard; whitespace `sourceMessageId` drop). |
| 6. Scope Control | 5 | Strictly scoped to `local-prefilter`; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean `start -> transition -> submit -> handoff` lifecycle with invariant bound `snapshotHash` (`sha256:321accd6a2cfefdc7e2029bc1008e3f19dbe6103ae8f17f4e989e4044de49d70`, `147` files). |
| 8. Maker-Checker Loop | 5 | Sanitized fresh-context handoff followed strictly (`makerHistoryIncluded: false`); immutable per-iteration artifacts preserved; verdict applied via `npx harness gate`. |
| 9. Evidence Quality | 5 | Concrete paths, all 9 new test names verified verbatim, exact 46-file hygiene count and max line count reproduced, verbatim hashes and honest `NOT_RUN` Chrome disclosure (`SPECIFIC`). |

## 8. Next Action
- Generator runs `npx harness transition implementing --json`, fixes blocking issues **B1–B4** (and optionally **NB1–NB4**), adds regression tests reproducing every confirmed failure path, re-runs all mandatory checks, submits Iteration 2 (`local-prefilter-iter-2`), and spawns a fresh-context independent Evaluator.
