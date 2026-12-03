# Independent Evaluation Report — `local-prefilter` (Iteration 2)

## 1. Binding & Integrity Verification
- **featureId**: `local-prefilter` (`Vietnamese Pre-Filter, Mandatory Redactor & Context Window`)
- **runId**: `run-20261203152032-4bf02ba1`
- **iteration**: `2` (`local-prefilter-iter-2`)
- **evaluatedAt**: `2026-12-03T16:16:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:acf4d7b847877c8e9b087ff1494678676a4c98d14f3c7d47b4647cca63cd8b27` (`147` files; independently verified verbatim via `npx harness snapshot --json`)
- **gitHead**: `7b189c8a86b3c0110a3e5075eab6ce632a66b990` (independently verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "local-prefilter"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-local-prefilter-iter-2.md`
- **recordPath**: `evaluations/evaluation-record-local-prefilter-iter-2.json`

## 2. Verdict Summary
- **Verdict**: **FAIL**
- **Rubric Average**: **4.67 / 5.00** (Min Score: **2** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **4** (`B1`, `B2`, `B3`, `B4`)
- **Non-Blocking Issues**: **2** (`NB1`, `NB2`)
- **Automatic FAIL Triggers**: **1** (Rubric Auto-FAIL #7: Unresolved critical security issue — secret leakage in mandatory redactor on space-grouped bank accounts/cards adjacent to weekdays/times and on common credential/token/OTP qualifiers)

> Iteration 2 cleanly resolved Iter-1 **B2** (redaction before 1,500-char slicing in `buildSingleChatContextWindow`/`SingleChatWindowBuffer`), **B4** (trimmed/blank `sourceMessageId` deduplication), **NB1–NB4** (spaced/hyphenated OTPs, `"chuyển qua"` & concise date follow-ups, trailing hyphen token boundaries, empty-bucket LRU protection, UTF-16 surrogate-safe slicing), and all specific Iter-1 examples in **B1** and single-message **B3**. All 11 mandatory checks pass with clean static hygiene (`over200=0`, `0` CR bytes, `0` `any`, `0` circular imports, `~0.053ms/msg`). However, fresh adversarial probing against the updated code uncovered **4 blocking defects** — including **two critical secret-leakage bypasses** where full 14–16 digit bank accounts/cards and common account passwords pass `prepareAutomaticExtraction` with `shouldExtract: true` and leak verbatim, a functional regression where `SHORT_CRED_DIRECT_RE` destroys meeting times after Vietnamese `"mk"` (`"mình"`), and a multi-message window bug where `evaluatePrefilterWindow` overrides `PAST_TENSE_ONLY`.

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:acf4d7b847877c8e9b087ff1494678676a4c98d14f3c7d47b4647cca63cd8b27`, `fileCount: 147`, `gitHead: 7b189c8a86b3c0110a3e5075eab6ce632a66b990` |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: local-prefilter`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 424ms |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 11 test files passed, 49/49 passed, 0 failed, 0 skipped; all 9 prefilter test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code, Static Hygiene & Iter-1 Resolution Audit
- **Files inspected**: `src/prefilter/text-normalize.ts` (35 lines), `src/prefilter/redactor.ts` (170 lines), `src/prefilter/intent-filter.ts` (133 lines), `src/prefilter/context-window.ts` (192 lines), `src/prefilter/pipeline.ts` (154 lines), `tests/local-prefilter-intent.test.ts` (115 lines), `tests/local-prefilter-redactor.test.ts` (123 lines), `tests/local-prefilter-window-and-pipeline.test.ts` (127 lines), `plans/local-prefilter.md` (24 lines), `evaluation-request.md` (52 lines), `feature_list.json`, `loop-state.md`, `.harness/runtime-state.json`, and `docs/{ARCHITECTURE,PRODUCT,RELIABILITY}.md`.
- **Static invariants**:
  - `over200 = []` across 60 checked files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root docs); 46 files under `src/, tests/, docs/, plans/` (max `src/domain/storage-repo.ts`: 193 lines excluding trailing newline); max overall `tools/ci-verify.sh` (196 lines).
  - `crFiles = []` (`0` CR bytes); `anyHits = []` (`0` `any`); `defaultExports = []` (named exports only); `cycles = []` (`0` circular imports across 26 `src/` TS files); `.sh` git modes `100755`.
- **Verified Iter-1 Fixes**:
  - **B2 resolved**: `SingleChatWindowBuffer.push()` redacts unconditionally before 1,500-char slicing; 6 boundary probes (API key, 12-digit account, reverse OTP, password, hyphenated card, spaced OTP straddling index 1,500) leaked `0` secret characters.
  - **B4 resolved**: `dedupeByStableIdKeepLatest()` trims `sourceMessageId` and ignores blank/whitespace-only IDs (`"   "`, `"\t\n"`).
  - **NB1–NB4 resolved**: Spaced/hyphenated 6-digit OTPs (`482 910`, `482-910`), `"chuyển qua"` & concise date follow-ups (`"thứ 5 đi"`, `"20/12 nhé"`), trailing `-` on JWT/provider tokens, empty-bucket LRU protection (250 empty chat pushes did not evict `"real-1"`; 101 real chats evicted `"chat-0"`), and surrogate-safe slicing (`"a".repeat(1499) + "📅x"` -> 1,499 chars, last code unit `0x61`) all verified.
  - **Performance**: 1,000 iterations of `redactSensitiveText` + `evaluateVietnameseIntent` completed in `52.49ms` (`~0.0525ms/msg`, well under the `< 10ms` target).

## 5. Blocking Issues (Must Fix Before PASS)

### B1. `SPACE_GROUPED_ACCOUNT_RE` Leaks Full 10–16 Digit Bank Accounts & Credit Cards Adjacent to Weekdays, Times, or Numbered Labels (`src/prefilter/redactor.ts`)
- **Location**: `src/prefilter/redactor.ts` line 59.
- **Root Cause**: Lookbehind `(?<!(?:\d |\d|[A-Za-z_]))` and lookahead `(?!(?: \d|\d|[A-Za-z_]|:\d))` abort matching whenever ANY single digit or token ending in a digit precedes or follows a space-grouped account/card number — which happens routinely alongside Vietnamese weekdays (`thứ 5`, `T6`), times (`7h30`, `15:30`), and numbered labels (`STK1`). Conversely, dates/times like `15/12` and `15:30` immediately before an account lose their trailing month/minute digits into the match.
- **Independent Reproductions**:
  - **Passes `prepareAutomaticExtraction` (`shouldExtract: true`) AND leaks verbatim**:
    - `"thứ 5 1903 4567 8901 23 họp xong chuyển tiền ăn trưa nhé"` -> `shouldExtract: true`, `redactionCount: 0`, output leaks **`1903 4567 8901 23`** verbatim.
    - `"T6 4111 2222 3333 4444 15:30 họp nhé"` -> `shouldExtract: true`, `redactionCount: 0`, output leaks **`4111 2222 3333 4444`** verbatim.
  - **Direct `redactSensitiveText` leaks (`redactionCount: 0`)**:
    - `"lúc 7h30 1903 4567 8901 23"` -> unchanged (leaks `1903 4567 8901 23`).
    - `"STK1 1234 5678 9012"` -> unchanged (leaks `1234 5678 9012`).
    - `"4111 2222 3333 4444 15:30"` and `"1234 5678 9012 3456 7h30"` -> unchanged (leak full 16-digit cards).
  - **Date/time corruption**:
    - `"ngày 15/12 1234 5678 9012 chuyển khoản nhé"` -> `"ngày 15/[REDACTED_ACCOUNT] chuyển khoản nhé"` (eats `/12`).
    - `"lúc 15:30 4111 2222 3333 4444"` -> `"lúc 15:[REDACTED_ACCOUNT]"` (eats `:30`).
- **Impact**: Violates Acceptance Criterion 2 and triggers **Rubric Automatic FAIL #7** (critical secret leakage directly onto the Gemini extraction path).
- **Required Fix**: Replace the `\d ` / ` \d` lookaround assertions with maximal pure digit-group matching (using `+` instead of `{1,5}` so 20+ digit runs are matched whole and rejected by `digits >= 9 && digits <= 19` in `replaceGroupedAccount`), while excluding digit groups attached to letters/underscores or date/time punctuation (e.g. `(?<![\dA-Za-z_/.])(?<!\d[:/-])\d{2,6}(?![\dA-Za-z_/:.-])(?: +\d{2,6}(?![\dA-Za-z_/:.-]))+`). Verify all reproduced cases mask the account/card while preserving `15/12`, `15:30`, `2026-12-15 07:00`, `STK:0123 456 789`, and 20-digit non-accounts.

### B2. Hardcoded `CRED_QUAL` Allowlist Leaks Passwords on Common Account Qualifiers (`gmail`/`email`/`zalo`/`ngân hàng`/`admin`/`vpn`/`wifi nhà`/`của sếp`), Misses Possessive Token/OTP Qualifiers, and Double-Redacts (`src/prefilter/redactor.ts`)
- **Location**: `src/prefilter/redactor.ts` lines 25–43, 48–51.
- **Root Cause**: `CRED_QUAL` enumerates only ~10 hardcoded words. Any other qualifier before `:`/`=`/`là` fails `CREDENTIAL_SEP_RE`, causing `CREDENTIAL_DIRECT_RE` to redact the qualifier word (`gmail:`, `zalo:`, `admin:`, `ngân`, `nhà:`, `của`) while exposing the actual password verbatim. Meanwhile, running `CREDENTIAL_DIRECT_RE` after `CREDENTIAL_SEP_RE` also double-redacts `"của"` in `"mật khẩu mới của mình là: NewPass@2026"`. Similarly, `EXPLICIT_TOKEN_RE` and `OTP_FORWARD_RE` miss common possessive/qualifier forms (`api key của mình là:`, `token đăng nhập:`, `OTP của em là`, `mã otp của mình:`).
- **Independent Reproductions**:
  - **Passes `prepareAutomaticExtraction` (`shouldExtract: true`) AND leaks verbatim**:
    - `"mai 9h họp, mật khẩu gmail: Abc@1234"` -> `shouldExtract: true`, output: `"mai 9h họp, mật khẩu [REDACTED_CREDENTIAL] Abc@1234"` (**leaks `Abc@1234`**).
    - `"chiều nay họp, pass zalo: ZaloPass1"` -> `shouldExtract: true`, `redactionCount: 0`, output: `"chiều nay họp, pass zalo: ZaloPass1"` (**leaks `ZaloPass1`**).
    - `"mai 8h họp, mật khẩu tài khoản ngân hàng: Vcb@2026"` -> `shouldExtract: true`, output: `"mai 8h họp, mật khẩu tài khoản [REDACTED_CREDENTIAL] hàng: Vcb@2026"` (**leaks `Vcb@2026`**).
  - **Additional `redactSensitiveText` leaks**:
    - `"mật khẩu email: Abc@1234"`, `"mật khẩu zalo: Zalo@2026"`, `"mật khẩu facebook: FbPass@99"`, `"mật khẩu vpn: VpnSecret88"`, `"mật khẩu wifi nhà: Home1234"`, `"mật khẩu của sếp là: SepPass99"`, `"password admin: Root@2026"`, `"password db: DbSecret!1"`, `"pass email: EmailPass1"`, `"pass ngân hàng: BankPass1"`, `"mk gmail: GmailPass1"`, `"mk zalo: ZaloPass1"` -> all leak the password verbatim.
    - `"api key của mình là: MyApiKey1234"`, `"token đăng nhập: MyTok1234"`, `"OTP của em là 482910"`, `"mã otp của mình: 482910"` -> all return `redactionCount: 0` and leak verbatim.
  - **Double-redaction corruption**:
    - `"mật khẩu mới của mình là: NewPass@2026"` -> `"mật khẩu mới [REDACTED_CREDENTIAL] mình là: [REDACTED_CREDENTIAL]"` (`count: 2`).
- **Impact**: Violates Acceptance Criterion 2 and triggers **Rubric Automatic FAIL #7** (critical secret leakage).
- **Required Fix**: Generalize qualifier phrases before explicit separators (`:`/`=`/`là`/`la`/`is`) instead of relying on a brittle closed word list: allow 0–4 short word qualifiers before `${SEP}` for unambiguous credential/token/OTP keywords (`mật khẩu`/`password`/`passwd`/`mã pin`, `api key`/`token`/`secret key`, `mã otp`/`otp`/`mã xác nhận`/`mã xác thực`), and 0–2 short word qualifiers before `[:=]` for short ambiguous keywords (`pass`/`mk`/`pin`). Ensure `CREDENTIAL_DIRECT_RE` never consumes a token ending in `:`/`=` or followed by `:`/`=`/`là` or `[REDACTED`, eliminating both qualifier-eating leaks and double-redaction. Add regression tests for all reproduced cases.

### B3. `SHORT_CRED_DIRECT_RE` Destroys Meeting Times After Vietnamese Pronoun `"mk"` (`"mình"`), Corrupting or Dropping Valid Scheduling Messages (`src/prefilter/redactor.ts`)
- **Location**: `src/prefilter/redactor.ts` line 45.
- **Root Cause**: In Vietnamese Zalo chat, `"mk"` is everyday shorthand for `"mình"` ("I/me"). `SHORT_CRED_DIRECT_RE` masks any 3+ char alphanumeric token containing a digit or symbol after `mk`/`pass`/`pin` without excluding clock times (`7h30`, `10h`, `8g30`, `7pm`), prices (`100k`), or percentages (`20%`, `100%`). Because mandatory redaction executes before intent evaluation in `prepareAutomaticExtraction`, valid Vietnamese scheduling messages have their meeting times destroyed and are dropped.
- **Independent Reproductions**:
  - `prepareAutomaticExtraction` on `"mk 10h đến họp nhé"` -> **`shouldExtract: false`** (`INSUFFICIENT_SCHEDULE_SIGNALS`), redacted: `"mk [REDACTED_CREDENTIAL] đến họp nhé"`.
  - `prepareAutomaticExtraction` on `"mk 7pm gặp nhau nhé"` -> **`shouldExtract: false`**, redacted: `"mk [REDACTED_CREDENTIAL] gặp nhau nhé"`.
  - `prepareAutomaticExtraction` on `"mk 8g30 sáng mai có mặt"` -> **`shouldExtract: false`**, redacted: `"mk [REDACTED_CREDENTIAL] sáng mai có mặt"`.
  - `prepareAutomaticExtraction` on `"mk 7h30 mai họp nhé"` -> `shouldExtract: true`, redacted: `"mk [REDACTED_CREDENTIAL] mai họp nhé"` (destroys `7h30` before Gemini extraction).
  - `redactSensitiveText("pass 100k nhé")` -> `"pass [REDACTED_CREDENTIAL] nhé"`; `redactSensitiveText("pin 20% thôi")` -> `"pin [REDACTED_CREDENTIAL] thôi"`.
- **Impact**: Functional regression violating Acceptance Criteria 1 & 2 (drops/corrupts valid Vietnamese scheduling times while masking normal non-secret phrases).
- **Required Fix**: Exclude clock times (`\d{1,2}(?:[hg]\d{0,2}|(?:am|pm))(?![A-Za-z0-9])`), currency amounts (`\d+k(?![A-Za-z0-9])`), and percentages (`\d+%`) from `SHORT_CRED_DIRECT_RE` (and restrict bare `pin <val>` without separator to 4–8 digit PINs), while keeping `"pass Admin@999"`, `"mk Pass@123"`, and `"PIN 4828"` redacted. Add regression tests covering both preservation and redaction.

### B4. `evaluatePrefilterWindow` Overrides `PAST_TENSE_ONLY` When a Prior Window Message Had Scheduling Context (`src/prefilter/intent-filter.ts`)
- **Location**: `src/prefilter/intent-filter.ts` lines 106–132.
- **Root Cause**: `evaluateVietnameseIntent("hôm qua 7h họp xong rồi")` returns `{ shouldExtract: false, signals: ["clock_time", "event_action"], reason: "PAST_TENSE_ONLY" }`, but `evaluatePrefilterWindow` does not short-circuit on `direct.reason === "PAST_TENSE_ONLY"`. Because `direct.signals` still includes `"clock_time"`, any prior scheduling message in the 5-message window causes `evaluatePrefilterWindow` to return `shouldExtract: true` (`FOLLOW_UP_TIME_OR_RESCHEDULE`).
- **Independent Reproduction**:
  - `prepareAutomaticExtraction({ chatId: "c1", messages: [{ chatId: "c1", text: "mai họp lúc mấy giờ?", timestampMs: 1000 }, { chatId: "c1", text: "hôm qua 7h họp xong rồi", timestampMs: 2000 }] })` -> **`shouldExtract: true`** (`signals: ["clock_time", "event_action"]`).
- **Impact**: Violates Acceptance Criterion 1 by triggering unnecessary Gemini calls on past-only meeting recaps whenever a prior message in the 5-message context window mentioned scheduling.
- **Required Fix**: Add `if (direct.reason === "PAST_TENSE_ONLY") { return direct; }` immediately after the `if (direct.shouldExtract)` check in `evaluatePrefilterWindow`, and add a multi-message regression test.

## 6. Non-Blocking Findings (Optional Hardening)
1. **NB1 (`src/prefilter/redactor.ts` line 33 & `src/prefilter/context-window.ts` line 112)**: When a credential placeholder `[REDACTED_CREDENTIAL]` is sliced at index 1,500 to fewer than 9 chars (e.g. `"[RED"`), re-running `redactSensitiveText` via `getWindow()` or `prepareAutomaticExtraction()` does not match `(?!\\[REDACTED)` and spuriously increments `redactionCount` to `1` on an already-redacted message (zero secret leaked; reproduced on `"a".repeat(1485) + " mật khẩu: SuperSecret999"` -> `pushedCount: 1, win1Count: 1, autoCount: 1`). Tightening the lookahead or avoiding slicing mid-placeholder makes re-redaction cleanly idempotent.
2. **NB2 (`src/prefilter/intent-filter.ts` line 13)**: `CLOCK_TIME_RE` matches `"5g"` inside `"mạng 5g chậm quá"`, so `evaluatePrefilterWindow` returns `shouldExtract: true` if that message directly follows a scheduling message. Minor Vietnamese `5g` (5 o'clock vs 5G network) ambiguity; could optionally ignore `5g` immediately following `mạng`/`sim`/`wifi`.

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (20 modules, 0 warnings), and 49/49 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports across 26 `src/` files. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | `plans/local-prefilter.md`, `evaluation-request.md`, `docs/*.md`, and all source/test/script files are `< 200` lines, pure LF, clear, and honest about offline scope. |
| 4. State Management | 5 | Canonical state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` cleanly (`valid: true`, `issues: []`). |
| 5. Verification Mechanisms | 2 | All 11 mandatory checks pass, latency improved to `~0.053ms/msg`, and Iter-1 B2/B4/NB1–NB4 were cleanly fixed, but tests only asserted narrow Iter-1 samples and missed 4 blocking defects: space-grouped account/card leaks adjacent to `thứ 5`/`T6`/`7h30`/`15:30` (B1), hardcoded `CRED_QUAL` password leaks on `gmail`/`zalo`/`ngân hàng`/`admin` + possessive OTP/API key leaks (B2), `SHORT_CRED_DIRECT_RE` corrupting `"mk 7h30"`/`"mk 10h"`/`"mk 7pm"` scheduling messages (B3), and `evaluatePrefilterWindow` overriding `PAST_TENSE_ONLY` (B4). |
| 6. Scope Control | 5 | Strictly scoped to `local-prefilter`; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean Iter-2 retry/submit/handoff lifecycle with invariant bound `snapshotHash` (`sha256:acf4d7b847877c8e9b087ff1494678676a4c98d14f3c7d47b4647cca63cd8b27`, `147` files). |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation followed strictly (`makerHistoryIncluded: false`); immutable `iter-1` artifacts preserved; verdict applied strictly via `npx harness gate`. |
| 9. Evidence Quality | 5 | Concrete paths, all 9 prefilter test names verified verbatim, verbatim `snapshotHash`/`fileCount`/`gitHead`, accurate command summaries, and honest `NOT_RUN` Chrome MV3 disclosure (`SPECIFIC`). |

## 8. Next Action
- Generator runs `npx harness transition implementing --json` (final bounded Iteration 3 of 3), fixes blocking issues **B1–B4** (and optionally **NB1–NB2**), adds regression tests reproducing every confirmed leak/corruption/window case, re-runs all mandatory checks, submits Iteration 3 (`local-prefilter-iter-3`), and spawns a fresh-context independent Evaluator.
