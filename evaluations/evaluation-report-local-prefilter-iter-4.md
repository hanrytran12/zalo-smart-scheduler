# Independent Evaluation Report — `local-prefilter` (Iteration 4)

## 1. Binding & Integrity Verification
- **featureId**: `local-prefilter` (`Vietnamese Pre-Filter, Mandatory Redactor & Context Window`)
- **runId**: `run-20261203170436-9d265816` (human-authorized follow-up run)
- **iteration**: `4` (`local-prefilter-iter-4`)
- **evaluatedAt**: `2026-12-03T17:25:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:060639f61ef3fecaafdb4ccb360769983f68805b3dab36333066cd85ad13aabf` (`148` files; independently verified verbatim via `npx harness snapshot --json`)
- **gitHead**: `7b189c8a86b3c0110a3e5075eab6ce632a66b990` (independently verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "local-prefilter"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-local-prefilter-iter-4.md`
- **recordPath**: `evaluations/evaluation-record-local-prefilter-iter-4.json`

## 2. Verdict Summary
- **Verdict**: **FAIL**
- **Rubric Average**: **4.56 / 5.00** (Min Score: **2** on `verificationMechanisms`; Evidence Quality: **4 / SPECIFIC**)
- **Blocking Issues**: **2** (`B1`, `B2` — both directly introduced by Iteration 4 regex changes)
- **Non-Blocking Issues**: **3** (`NB1` new niche leaks/FPs, `NB2` minor test-name transcription typo in `evaluation-request.md`, `NB3` human-deferred Iter-3 NB1–NB3)
- **Automatic FAIL Triggers**: **1** (Rubric Auto-FAIL #7: Unresolved critical security issue — Iteration 4 `TOKEN_END_GUARD` rejects closing brackets `)`/`]`, leaking parenthesized/bracketed passwords verbatim on realistic Vietnamese meeting messages passing `prepareAutomaticExtraction` with `shouldExtract: true`, including 5 cases that were masked in Iteration 3)

> Iteration 4 cleanly resolved all 10 explicitly listed Iteration 3 **B1** cases (`Wi-Fi:`, `wifi 5G:`, `e-mail:`, `Office365:`, `wifi tầng 2:`, `phòng 2:`, `admin1:`, `pass phòng họp zoom:`, `api key gemini 2:`), all 15 Iteration 3 **B2** `"mk <verb> là <time/date>"` + `"pin máy là 15% rồi"` cases, and Iter-3 **NB4** (clean split into `src/prefilter/redactor-patterns.ts` at 105 lines and `src/prefilter/redactor.ts` at 137 lines), while passing all 11 mandatory checks and preserving static hygiene (`over200=0`, `0` CR bytes, `0` `any`, `0` circular imports, `~0.183ms/msg`, zero ReDoS). However, independent adversarial probing uncovered **2 severe Iteration 4 regressions** in `src/prefilter/redactor-patterns.ts`:
> 1. **B1 (Iter-4 Functional & AC-2 Regression)**: Expanding `QUAL_WORD` to start with `\p{N}` causes `CREDENTIAL_SHORT_PUNCT_SEP_RE`, `CREDENTIAL_LONG_SEP_RE`, and `EXPLICIT_TOKEN_RE` to treat `HH:MM` clock times (`15:30`, `09:00`, `14:30`, ...) and ISO-8601 timestamps (`2026-12-15T15:30:00+07:00`) as `"<qualifier>: <secret>"`, rewriting them to `HH:[REDACTED_CREDENTIAL]` / `YYYY-MM-DDTHH:[REDACTED_TOKEN]`. This regresses the Iter-3-verified case `"mk 15:30 mai họp nhé"`, corrupts **18/21** probed `mk/pass/pin ... HH:MM` messages and **16/16** clock/ISO probes, and silently drops **10+ valid Vietnamese scheduling messages** (including multi-message follow-up `["mai họp lúc mấy giờ?", "mk 15:30"]`) to `shouldExtract: false`.
> 2. **B2 (Iter-4 Security Regression — Rubric Auto-FAIL #7)**: `TOKEN_END_GUARD = (?![^\s"',;:=])(?!\s*[:=])` excludes closing brackets `)` and `]`, causing **7/7** realistic parenthesized/bracketed meeting messages passing `prepareAutomaticExtraction` with `shouldExtract: true` (`"(pass wifi HomeWifi88)"`, `"(mk là Pass@2026)"`, `"(pass Admin@999)"`, `"(mk zalo là Zalo@2026)"`, `"[mk là Pass@2026]"`, `"(mật khẩu wifi 5G Office5G@2026)"`, `"(password phòng 2 Room2Pass!9)"`) to leak passwords verbatim to Gemini (regressing 5 cases that passed in Iteration 3).

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:060639f61ef3fecaafdb4ccb360769983f68805b3dab36333066cd85ad13aabf`, `fileCount: 148`, `gitHead: 7b189c8a86b3c0110a3e5075eab6ce632a66b990` |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: local-prefilter`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 223ms |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 11 test files passed, 49/49 passed, 0 failed, 0 skipped (8/9 prefilter names exact; 1 minor transcription slip on `evaluation-request.md` line 43) |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code, Static Hygiene & Prior-Fix Verification Audit
- **Files inspected**: `src/prefilter/text-normalize.ts` (47 lines), `src/prefilter/redactor-patterns.ts` (105 lines), `src/prefilter/redactor.ts` (137 lines), `src/prefilter/intent-filter.ts` (140 lines), `src/prefilter/context-window.ts` (192 lines), `src/prefilter/pipeline.ts` (154 lines), `tests/local-prefilter-intent.test.ts` (126 lines), `tests/local-prefilter-redactor.test.ts` (140 lines), `tests/local-prefilter-window-and-pipeline.test.ts` (127 lines), `plans/local-prefilter.md` (25 lines), `evaluation-request.md` (50 lines), `feature_list.json`, `loop-state.md`, `.harness/runtime-state.json`, `docs/{ARCHITECTURE,PRODUCT,RELIABILITY}.md`, and `evaluations/evaluation-report-local-prefilter-iter-3.md`.
- **Static invariants**:
  - `over200 = []` across 61 checked files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root docs); 47 files in `src/, tests/, docs/, plans/` (max `src/domain/storage-repo.ts` at 193 lines / 194 splitLines; `tools/ci-verify.sh` at 196 lines).
  - `crFiles = []`, `evalCrFiles = []` (`0` CR bytes across all source, test, doc, script, and immutable evaluation files; `iter-1..iter-3` artifacts untouched).
  - `anyHits = []` (`0` uses of `any`); `defaultExports = []` (named exports only); `cycles = []` (`0` circular imports across 27 `src/` TS files); `.sh` git index modes `100755`.
- **Verified Iter-3 B1, B2 & Prior-Iteration Resolutions**:
  - **Iter-3 B1 (10/10 exact cases) verified**: `"mật khẩu Wi-Fi: OfficeWifi@2026"`, `"mật khẩu wifi 5G: Office5G@2026"`, `"pass wifi 5G: Office5G@2026"`, `"mật khẩu e-mail: MailSecret@99"`, `"mật khẩu Office365: O365Pass!23"`, `"mật khẩu wifi tầng 2: Tang2@2026"`, `"mật khẩu phòng 2: Room2Pass!9"`, `"password admin1: Admin1@2026"`, `"pass phòng họp zoom: 889900"`, and `"api key gemini 2: MyGeminiKey123"` all mask cleanly (`count: 1`, `idemCount: 0`, intact labels, zero leaked secrets), along with `=` and verbal `mật khẩu ... là` variants.
  - **Iter-3 B2 (15/15 `mk <verb> là` + `pin` % cases) verified**: All 15 `"mk <verb> là <time/date>"` messages (`mk chắc là 8h30 mới tới họp`, `mk nghĩ là mai 9h họp nhé`, `mk thấy lịch là thứ 5 họp nhé`, `mk chốt là 15h chiều nay họp`, `mk xác nhận là 10h họp nhé`, etc.) pass `prepareAutomaticExtraction` intact (`shouldExtract: true`, `redactionCount: 0`), and `"pin máy là 15% rồi"`, `"pin còn là 20% thôi"`, `"pin là 1000%"` remain unredacted while `"pin là 4829"` and `"pin máy là 4829"` mask cleanly.
  - **Iter-1 & Iter-2 invariants verified**: All 14 bank/card probes mask cleanly while preserving dates/times/labels; cross-chat mixing throws `CrossChatMixingError`; pre-truncation redaction across all 3 sources and `SingleChatWindowBuffer` stays idempotent (`truncReRedact: 0`); `PAST_TENSE_ONLY` window short-circuits; benchmark 1,000 iterations = `183.26ms` (`~0.1833ms/msg`, `< 10ms` target) with adversarial 1,500–2,000 char ReDoS inputs completing in `0.21–1.44ms`.

## 5. Blocking Issues (Must Fix Before PASS)

### B1. Iter-4 Regression: `QUAL_WORD` Leading-Digit Expansion Corrupts `HH:MM` Clock Times and ISO-8601 Timestamps and Drops Everyday Vietnamese Scheduling Messages (`src/prefilter/redactor-patterns.ts`)
- **Locations**: `src/prefilter/redactor-patterns.ts` lines 15–17 (`QUAL_WORD`, `GEN_QUAL_4`, `GEN_QUAL_3`), lines 29–43 (`EXPLICIT_TOKEN_RE`, `CREDENTIAL_LONG_SEP_RE`, `CREDENTIAL_SHORT_PUNCT_SEP_RE`).
- **Root Cause**: `QUAL_WORD = (?!${VERBAL_WORD})[\p{L}\p{N}][\p{L}\p{N}-]{0,19}` matches standalone hour digits (`15`, `09`, `08`, `14`) and ISO date+hour prefixes (`2026-12-15T15`, `2026-12-15T09`). Because `PUNCT_SEP` / `SEP` allows zero spaces before `:`, any `HH:MM` clock time or ISO-8601 timestamp within 0–3 words after `mk`/`pass`/`pin` (or 0–4 words after `mật khẩu`/`password`/`token`) has its minutes/seconds replaced with `[REDACTED_CREDENTIAL]` or `[REDACTED_TOKEN]`.
- **Independent Reproductions**:
  - **Direct Regression of Previously-Verified Iter-3 Case** (`evaluations/evaluation-report-local-prefilter-iter-3.md` line 50):
    - `"mk 15:30 mai họp nhé"` -> `"mk 15:[REDACTED_CREDENTIAL] mai họp nhé"` (`redactionCount: 1`; was `0` in Iter-3!)
  - **Silently Dropped (`shouldExtract: false`, `INSUFFICIENT_SCHEDULE_SIGNALS`)**:
    - `"mk 15:30 họp nhé"` -> `"mk 15:[REDACTED_CREDENTIAL] họp nhé"`
    - `"mk 15:30 đến họp nhé"` -> `"mk 15:[REDACTED_CREDENTIAL] đến họp nhé"`
    - `"mk họp 15:30 nhé"` -> `"mk họp 15:[REDACTED_CREDENTIAL] nhé"`
    - `"mk lúc 09:00 đến họp nhé"` -> `"mk lúc 09:[REDACTED_CREDENTIAL] đến họp nhé"`
    - `"mk lúc 14:00 họp team nhé"` -> `"mk lúc 14:[REDACTED_CREDENTIAL] họp team nhé"`
    - `"mk vào 09:15 họp zoom nhé"` -> `"mk vào 09:[REDACTED_CREDENTIAL] họp zoom nhé"`
    - `"mk dời sang 14:30 đi"` -> `"mk dời sang 14:[REDACTED_CREDENTIAL] đi"`
    - `"mk đặt lịch 16:45 nhé"` -> `"mk đặt lịch 16:[REDACTED_CREDENTIAL] nhé"`
    - `"mk bận 10:00 họp rồi"` -> `"mk bận 10:[REDACTED_CREDENTIAL] họp rồi"`
    - `"mk tới lúc 08:45 họp nhé"` -> `"mk tới lúc 08:[REDACTED_CREDENTIAL] họp nhé"`
    - `"pin sạc tới 15:30 họp nhé"` -> `"pin sạc tới 15:[REDACTED_CREDENTIAL] họp nhé"`
    - `"gửi mật khẩu lúc 15:30 họp nhé"` -> `"gửi mật khẩu lúc 15:[REDACTED_CREDENTIAL] họp nhé"`
    - `"nhớ đổi password lúc 09:00 sáng mai"` -> `"nhớ đổi password lúc 09:[REDACTED_CREDENTIAL] sáng mai"`
    - **Multi-message follow-up**: `["mai họp lúc mấy giờ?", "mk 15:30"]` -> `"mk 15:[REDACTED_CREDENTIAL]"` (`shouldExtract: false`!)
  - **ISO-8601 Timestamps Destroyed (violates `plans/local-prefilter.md` AC 2 `"while preserving valid dates and ISO timestamps"`)**:
    - `"mk họp 2026-12-15T15:30:00+07:00 nhé"` -> `"mk họp 2026-12-15T15:[REDACTED_CREDENTIAL] nhé"` (also dropped!)
    - `"mk hẹn 2026-12-15 15:30 nhé"` -> `"mk hẹn 2026-12-15 15:[REDACTED_CREDENTIAL] nhé"` (also dropped!)
    - `"password reset 2026-12-15T09:00:00+07:00"` -> `"password reset 2026-12-15T09:[REDACTED_CREDENTIAL]"`
    - `"token expires 2026-12-15T09:00:00+07:00"` -> `"token expires 2026-12-15T09:[REDACTED_TOKEN]"`
  - **Minutes Destroyed Before Gemini (`shouldExtract: true` with mangled time)**:
    - `"mk mai 15:30 họp nhé"`, `"mk hẹn 08:30 sáng mai nhé"`, `"mk chiều nay 15:30 họp"`, `"mk thứ 5 14:30 họp nhé"`, `"mk chốt 10:30 mai họp nhé"`, `"mk hẹn gặp 09:30 sáng mai"`, `"mk rảnh 14:00 chiều nay họp"`, `"mk có lịch 10:15 sáng mai"`, `"mk xin dời 16:00 chiều nay"`, `"pass deadline 17:00 mai nộp nhé"`.
- **Impact**: Direct Iteration 4 regression violating Acceptance Criteria 1 & 2 (destroys `HH:MM` clock times and ISO timestamps and silently drops everyday Vietnamese scheduling messages).
- **Required Fix**:
  - Guard `QUAL_WORD` against matching ISO timestamp prefixes (`(?!\d{4}-\d{2}-\d{2}T)`) and standalone clock-time hours immediately preceding `:[0-5]\d` (`(?!(?:[01]?\d|2[0-3]):[0-5]\d(?:am|pm)?(?![A-Za-z0-9]))`), preserving numbered credential qualifiers (`mật khẩu phòng 2: Room2Pass!9`, `mật khẩu phòng 2:889900`, `wifi 5G:`, `admin1:`, `gemini 2:`) while leaving all `HH:MM` times and ISO-8601 timestamps untouched.

### B2. Iter-4 Security Regression: `TOKEN_END_GUARD` Excludes Closing Brackets `)`/`]`, Leaking Parenthesized/Bracketed Passwords Verbatim on Meeting Messages (`src/prefilter/redactor-patterns.ts`)
- **Location**: `src/prefilter/redactor-patterns.ts` line 25 (`TOKEN_END_GUARD`), applied to lines 46–69 (`CREDENTIAL_SHORT_VERBAL_SEP_RE`, `CREDENTIAL_DIRECT_RE`, `CREDENTIAL_DIRECT_QUAL_RE`, `SHORT_CRED_DIRECT_RE`).
- **Root Cause**: `TOKEN_END_GUARD = "(?![^\\s\"',;:=])(?!\\s*[:=])"` treats closing brackets `)`, `]`, `}` as mid-token characters rather than token terminators. Because `)` and `]` are outside `[A-Za-z0-9._@$!%*#?&-]`, every parenthesized or bracketed direct/verbal credential fails `TOKEN_END_GUARD`, backtracks, fails to match, and leaks the password verbatim.
- **Independent Reproductions (`7/7` pass `prepareAutomaticExtraction` with `shouldExtract: true` and leak verbatim to Gemini; first 5 are direct regressions from Iter-3)**:
  - `"mai 9h họp nhé (pass wifi HomeWifi88)"` -> unchanged (**leaks `HomeWifi88`**)
  - `"mai 9h họp nhé (mk là Pass@2026)"` -> unchanged (**leaks `Pass@2026`**)
  - `"mai 9h họp nhé (pass Admin@999)"` -> unchanged (**leaks `Admin@999`**)
  - `"mai 9h họp nhé (mk zalo là Zalo@2026)"` -> unchanged (**leaks `Zalo@2026`**)
  - `"mai 9h họp nhé [mk là Pass@2026]"` -> unchanged (**leaks `Pass@2026`**)
  - `"mai 9h họp nhé (mật khẩu wifi 5G Office5G@2026)"` -> unchanged (**leaks `Office5G@2026`**)
  - `"mai 9h họp nhé (password phòng 2 Room2Pass!9)"` -> `"mai 9h họp nhé (password [REDACTED_CREDENTIAL] 2 Room2Pass!9)"` (**corrupts `"phòng"` & leaks `Room2Pass!9`!**)
- **Impact**: Directly violates Acceptance Criterion 2 and triggers **Rubric Automatic FAIL #7** (critical secret leakage onto the Gemini extraction path).
- **Required Fix**:
  - Exempt closing delimiters `)`, `]`, `}` in `TOKEN_END_GUARD` (`(?![^\s"',;:=)\]}])(?!\s*[:=])`) and exclude `)\]` from `CREDENTIAL_DIRECT_QUAL_RE`'s value class (`[^\s"',;:=)\]}]`) so parenthesized/bracketed secrets redact cleanly to `(pass wifi [REDACTED_CREDENTIAL])` without backtracking past `:`/`=`.

## 6. Non-Blocking Findings
1. **NB1 (New — `src/prefilter/redactor-patterns.ts` lines 15, 19–20, 46–64)**: Additional niche credential edge cases worth opportunistic hardening:
   - Dotted/underscored qualifiers in `QUAL_WORD`: `"mật khẩu wifi 2.4G: Wifi24G@2026"`, `"pass wifi 2.4G: Wifi24G@2026"`, `"mật khẩu Wi-Fi_2: Secret@2026"`, `"mật khẩu office.365: O365@2026"`.
   - Verbal/direct `pass`/`mk` with `zoom` / `wifi 5G` without colon: `"pass zoom là 889900"`, `"pass phòng họp zoom là 889900"`, `"mk zoom là 889900"`, `"pass zoom 889900"`, `"pass wifi 5G là Office5G@2026"`.
   - 5-word qualifier before `:`: `"mật khẩu phòng họp tầng 2 mới: Room2Pass!9"` redacts `"phòng"` and leaks `Room2Pass!9`.
   - Benign `"nhớ mang mật khẩu wifi mai 9h họp"` redacts `"mai"` via `CREDENTIAL_DIRECT_QUAL_RE`.
2. **NB2 (New — `evaluation-request.md` line 43)**: Minor transcription omission in 1 of 9 prefilter test names: wrote `"local-prefilter mandatory idempotent redaction before 1,500-char truncation across SingleChatWindowBuffer and all 3 sources"` instead of the exact Vitest test name `"local-prefilter mandatory sensitive data redactor > enforces mandatory idempotent redaction before 1,500-char truncation across SingleChatWindowBuffer and all 3 sources"`.
3. **NB3 (Human-Deferred from Iter-3 NB1–NB3)**: `safeSliceUtf16()` unbounded `[REDACTED_` rollback (`src/prefilter/text-normalize.ts:33-39`), `evaluatePrefilterWindow()` missing `prior.reason !== "PAST_TENSE_ONLY"` guard (`src/prefilter/intent-filter.ts:127-130`), and niche account formats (`TK1:1234 5678 9012`, `12345678 9012`, `1234 5678 9012-3456`, direct tab-separated `redactSensitiveText`).

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (20 modules, 0 warnings, 223ms), and 49/49 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports across 27 `src/` TS files. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | `plans/local-prefilter.md` (25 lines, includes `redactor-patterns.ts`), `docs/*.md`, and all source/test/script files are `< 200` lines, pure LF, clear, and honest about offline scope. |
| 4. State Management | 5 | Canonical state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` cleanly (`valid: true`, `issues: []`). |
| 5. Verification Mechanisms | 2 | All 11 mandatory checks pass and all Iter-3 explicitly listed B1/B2 cases pass, but Iter-4 changes introduced two severe regressions: B1 (`QUAL_WORD` leading digits corrupt `HH:MM` clock times and ISO-8601 timestamps into `HH:[REDACTED_CREDENTIAL]`, regressing `"mk 15:30 mai họp nhé"` and dropping 10+ everyday scheduling messages) and B2 (`TOKEN_END_GUARD` rejects `)`/`]`, leaking 7/7 parenthesized/bracketed passwords verbatim onto the Gemini path, triggering Auto-FAIL #7). |
| 6. Scope Control | 5 | Strictly scoped to `local-prefilter` per human-authorized follow-up (including `src/prefilter/redactor-patterns.ts` declared in `plans/local-prefilter.md`); `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean follow-up `start -> implementing -> self_verifying -> checkpointed -> awaiting_review` lifecycle with invariant bound `snapshotHash` (`sha256:060639f61ef3fecaafdb4ccb360769983f68805b3dab36333066cd85ad13aabf`, `148` files). |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation followed strictly (`makerHistoryIncluded: false`); immutable `iter-1..iter-3` artifacts preserved untouched; verdict applied strictly via `npx harness gate`. |
| 9. Evidence Quality | 4 | Concrete paths, verbatim `snapshotHash`/`fileCount`/`gitHead`, all command outputs independently reproduced, and honest `NOT_RUN` Chrome MV3 disclosure (`SPECIFIC`); minor deduction for omitting `"sensitive data redactor > enforces"` on 1 of 9 listed test names (`evaluation-request.md` line 43). |

## 8. Next Action
- Apply `FAIL` verdict strictly via `npx harness gate evaluations/evaluation-record-local-prefilter-iter-4.json --json`.
- Fix **B1** (guard `QUAL_WORD` against `HH:MM` clock hours and `YYYY-MM-DDT` ISO timestamp prefixes + add regression tests for `mk 15:30` scheduling messages, multi-message `mk 15:30` follow-up, and ISO timestamps) and **B2** (exempt closing brackets `)\]` in `TOKEN_END_GUARD` + add regression tests for parenthesized/bracketed credentials `(pass wifi HomeWifi88)`, `(mk là Pass@2026)`, `(password phòng 2 Room2Pass!9)`), and optionally address NB1–NB2.
