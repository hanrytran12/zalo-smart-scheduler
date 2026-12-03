# Independent Evaluation Report — `local-prefilter` (Iteration 3)

## 1. Binding & Integrity Verification
- **featureId**: `local-prefilter` (`Vietnamese Pre-Filter, Mandatory Redactor & Context Window`)
- **runId**: `run-20261203152032-4bf02ba1`
- **iteration**: `3` (`local-prefilter-iter-3`)
- **evaluatedAt**: `2026-12-03T16:45:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:98daa1b36966a76ba84fc902d879ac245f49ed3801c23b7ba4d201326c527e49` (`147` files; independently verified verbatim via `npx harness snapshot --json`)
- **gitHead**: `7b189c8a86b3c0110a3e5075eab6ce632a66b990` (independently verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "local-prefilter"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-local-prefilter-iter-3.md`
- **recordPath**: `evaluations/evaluation-record-local-prefilter-iter-3.json`

## 2. Verdict Summary
- **Verdict**: **FAIL** (Iteration 3 of 3 retry budget exhausted — escalates cleanly to Human via V2 runtime gate)
- **Rubric Average**: **4.67 / 5.00** (Min Score: **2** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **2** (`B1`, `B2`)
- **Non-Blocking Issues**: **4** (`NB1`, `NB2`, `NB3`, `NB4`)
- **Automatic FAIL Triggers**: **1** (Rubric Auto-FAIL #7: Unresolved critical security issue — password leakage on realistic Vietnamese office/meeting messages passing `prepareAutomaticExtraction` with `shouldExtract: true`, compounded by a regex backtracking corruption bug)

> Iteration 3 cleanly resolved every specifically reproduced Iteration 2 case (**B1** space-grouped accounts adjacent to `thứ 5`/`T6`/`7h30`/`15:30`/`STK1`/`15/12`, **B2** letter-only credential/token/OTP qualifiers & zero double-redaction, **B3** direct `mk 10h`/`mk 7h30`/`mk 7pm`/`mk 8g30`/`pass 100k`/`pin 20%`, **B4** `PAST_TENSE_ONLY` window short-circuit, **NB1** placeholder-safe slicing idempotency, **NB2** `mạng 5g` exclusion) while preserving all Iteration 1 fixes, clean static hygiene (`over200=0`, `0` CR bytes, `0` `any`, `0` circular imports), and fast execution (`~0.045ms/msg`, zero ReDoS). However, independent adversarial probing uncovered **2 blocking defects** in `src/prefilter/redactor.ts`: (1) **B1** — `QUAL_WORD` rejects hyphens/digits AND `CREDENTIAL_DIRECT_*` lacks a token-end anchor before `(?!\s*[:=])`, causing regex backtracking that corrupts labels (`[REDACTED_CREDENTIAL]i:`, `[REDACTED_CREDENTIAL]l:`, `[REDACTED_CREDENTIAL]5:`, `[REDACTED_CREDENTIAL]1:`) and **leaks real passwords verbatim** on messages passing `prepareAutomaticExtraction` (`mật khẩu Wi-Fi:`, `mật khẩu wifi 5G:`, `pass wifi 5G:`, `mật khẩu e-mail:`, `mật khẩu Office365:`, `mật khẩu wifi tầng 2:`, `mật khẩu phòng 2:`, `password admin1:`, `pass phòng họp zoom:`); and (2) **B2 (Iter-3 Regression)** — `CREDENTIAL_SHORT_SEP_RE` combines `GEN_QUAL_2` with verbal `"là"`/`"la"`/`"is"` without `NOT_NON_SECRET`, corrupting **15/15** and silently dropping **6/15** everyday Vietnamese `"mk <verb> là <time/date>"` scheduling messages (`"mk chắc là 8h30 mới tới họp"`, `"mk nghĩ là mai 9h họp nhé"`, `"mk thấy lịch là thứ 5 họp nhé"`, `"mk chốt là 15h chiều nay họp"`, `"mk xác nhận là 10h họp nhé"`).

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:98daa1b36966a76ba84fc902d879ac245f49ed3801c23b7ba4d201326c527e49`, `fileCount: 147`, `gitHead: 7b189c8a86b3c0110a3e5075eab6ce632a66b990` |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: local-prefilter`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 425ms |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 11 test files passed, 49/49 passed, 0 failed, 0 skipped; all 9 prefilter test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code, Static Hygiene & Prior-Fix Verification Audit
- **Files inspected**: `src/prefilter/text-normalize.ts` (47 lines), `src/prefilter/redactor.ts` (196 lines; 197 splitLines with trailing LF), `src/prefilter/intent-filter.ts` (140 lines), `src/prefilter/context-window.ts` (192 lines), `src/prefilter/pipeline.ts` (154 lines), `tests/local-prefilter-intent.test.ts` (126 lines), `tests/local-prefilter-redactor.test.ts` (113 lines), `tests/local-prefilter-window-and-pipeline.test.ts` (127 lines), `plans/local-prefilter.md` (24 lines), `evaluation-request.md` (49 lines), `feature_list.json`, `loop-state.md`, `.harness/runtime-state.json`, `docs/{ARCHITECTURE,PRODUCT,RELIABILITY}.md`, and prior immutable reports (`iter-1`, `iter-2`).
- **Static invariants**:
  - `over200 = []` across 59 checked files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root docs); 46 files in `src/, tests/, docs/, plans/` (45 excluding `plans/.gitkeep`; max `src/prefilter/redactor.ts` at 196 lines / 197 splitLines).
  - `crFiles = []` (`0` CR bytes across all source/test/doc/script/evaluation files).
  - `anyHits = []` (`0` uses of `any`); `defaultExports = []` (named exports only); `cycles = []` (`0` circular imports across 26 `src/` TS files); `.sh` git index modes `100755`.
- **Verified Iter-1 & Iter-2 Resolutions**:
  - **Iter-2 B1 verified**: All 8 Iter-2 bank/card probes (`thứ 5 1903 4567 8901 23`, `T6 4111 2222 3333 4444 15:30`, `lúc 7h30 1903 4567 8901 23`, `STK1 1234 5678 9012`, `4111 2222 3333 4444 15:30`, `1234 5678 9012 3456 7h30`, `ngày 15/12 1234 5678 9012`, `lúc 15:30 4111 2222 3333 4444`) plus `2026-12-15 1234 5678 9012`, `ngày 15/12/2026 4111 2222 3333 4444`, `STK:0123 456 789`, `Thẻ:4111-2222-3333-4444`, `19034567890123-TCB`, `VCB-123456789012`, and NBSP `4111\u00A02222\u00A03333\u00A04444` mask cleanly while preserving dates, times, and 20-digit non-accounts.
  - **Iter-2 B2 (letter-only qualifiers) verified**: All 19 Iter-2 qualifier probes (`gmail`, `email`, `zalo`, `facebook`, `vpn`, `wifi nhà`, `của sếp`, `tài khoản ngân hàng`, `admin`, `db`, `api key của mình là:`, `token đăng nhập:`, `OTP của em là`, `mã otp của mình:`) mask cleanly with single-count idempotency on `"mật khẩu mới của mình là: NewPass@2026"` (`count: 1`, re-run `count: 0`).
  - **Iter-2 B3 (direct `mk` without `là`) verified**: `"mk 10h đến họp nhé"`, `"mk 7pm gặp nhau nhé"`, `"mk 8g30 sáng mai có mặt"`, `"mk 7h30 mai họp nhé"`, `"mk 9h30 sáng mai gặp nhé"`, `"mk 15:30 mai họp nhé"`, `"mk 15/12 họp team nhé"`, `"pass 100k nhé"`, `"pin 20% thôi"`, `"mk ở phòng 302"` all pass intact (`redactionCount: 0`).
  - **Iter-2 B4 & NB1–NB2 verified**: `PAST_TENSE_ONLY` short-circuits in `evaluatePrefilterWindow`, truncated `[REDACTED_*]` placeholders at index `1500` are idempotent (`rereadCount: 0`, zero leaked secret chars, zero broken UTF-16 surrogates), and `"mạng 5g chậm quá"` / `"wifi 5g yếu quá"` no longer trigger follow-ups.
  - **Performance & ReDoS**: 1,000 iterations of `redactSensitiveText` + `evaluateVietnameseIntent` completed in `45.21ms` (`~0.0452ms/msg`, well under the `< 10ms` target); adversarial 1,500–2,000 char inputs completed in `0.14–0.82ms/msg` with zero catastrophic backtracking.

## 5. Blocking Issues (Must Fix Before PASS)

### B1. Hyphenated/Alphanumeric Qualifiers & Backtracking Bug in `CREDENTIAL_DIRECT_*` Leak Passwords Verbatim on Meeting Messages (`src/prefilter/redactor.ts`)
- **Locations**: `src/prefilter/redactor.ts` lines 26–30 (`QUAL_WORD`, `GEN_QUAL_2`), lines 45–60 (`CREDENTIAL_SHORT_SEP_RE`, `CREDENTIAL_DIRECT_RE`, `CREDENTIAL_DIRECT_QUAL_RE`, `SHORT_CRED_DIRECT_RE`).
- **Root Causes**:
  1. `QUAL_WORD` matches only pure Unicode letters (`[\p{L}]{1,16}`), rejecting everyday hyphenated or alphanumeric qualifiers (`Wi-Fi`, `e-mail`, `5G`, `Office365`, `tầng 2`, `phòng 2`, `admin1`, `gemini 2`).
  2. `CREDENTIAL_DIRECT_RE`, `CREDENTIAL_DIRECT_QUAL_RE`, and `SHORT_CRED_DIRECT_RE` check `(?!\s*[:=])` without anchoring the end of the captured value (`(?![^\s"',;:=])`). When a hyphenated/alphanumeric qualifier ends with `:`, the regex engine backtracks 1 character, redacts the qualifier prefix, leaves the final character + `:`, and exposes the real password verbatim.
  3. The negative lookahead guard inside `CREDENTIAL_DIRECT_RE`/`CREDENTIAL_DIRECT_QUAL_RE` (`(?!(?:\s+[\p{L}]{1,16}){0,4}\s*(?:[:=]|...))`) also excludes digits/hyphens, so numbered qualifiers (`wifi tầng 2:`, `phòng 2:`) bypass the guard, redact `"tầng"`/`"phòng"`, and leak the real password.
- **Independent Reproductions (ALL pass `prepareAutomaticExtraction` with `shouldExtract: true` and leak verbatim to Gemini)**:
  - `"mai 9h họp phòng 201 nhé, mật khẩu Wi-Fi: OfficeWifi@2026"` -> `"mai 9h họp phòng 201 nhé, mật khẩu [REDACTED_CREDENTIAL]i: OfficeWifi@2026"` (**corrupts `Wi-Fi` & leaks `OfficeWifi@2026`**)
  - `"mai 9h họp nhé, mật khẩu wifi 5G: Office5G@2026"` -> unchanged (**leaks `Office5G@2026`**)
  - `"mai 9h họp nhé, pass wifi 5G: Office5G@2026"` -> unchanged (**leaks `Office5G@2026`**)
  - `"mai 9h họp nhé, mật khẩu e-mail: MailSecret@99"` -> `"...mật khẩu [REDACTED_CREDENTIAL]l: MailSecret@99"` (**corrupts `e-mail` & leaks `MailSecret@99`**)
  - `"mai 9h họp nhé, mật khẩu Office365: O365Pass!23"` -> `"...mật khẩu [REDACTED_CREDENTIAL]5: O365Pass!23"` (**corrupts `Office365` & leaks `O365Pass!23`**)
  - `"mai 9h họp nhé, mật khẩu wifi tầng 2: Tang2@2026"` -> `"...mật khẩu wifi [REDACTED_CREDENTIAL] 2: Tang2@2026"` (**redacts `tầng` & leaks `Tang2@2026`**)
  - `"mai 9h họp nhé, mật khẩu phòng 2: Room2Pass!9"` -> `"...mật khẩu [REDACTED_CREDENTIAL] 2: Room2Pass!9"` (**redacts `phòng` & leaks `Room2Pass!9`**)
  - `"mai 9h họp nhé, password admin1: Admin1@2026"` -> `"...password [REDACTED_CREDENTIAL]1: Admin1@2026"` (**corrupts `admin1` & leaks `Admin1@2026`**)
  - `"mai 9h họp zoom nhé, pass phòng họp zoom: 889900"` -> unchanged (**leaks `889900`**, 3 qualifier words before `:` exceeds `GEN_QUAL_2`)
  - Direct token probe: `"api key gemini 2: MyGeminiKey123"` -> unchanged (`redactionCount: 0`, **leaks `MyGeminiKey123`**).
- **Impact**: Directly violates Acceptance Criterion 2 and triggers **Rubric Automatic FAIL #7** (critical secret leakage directly onto the Gemini extraction path).
- **Required Fix**:
  - Expand `QUAL_WORD` (and the lookahead word class in `CREDENTIAL_DIRECT_*` / `SHORT_CRED_DIRECT_RE`) to `[\p{L}\p{N}-]{1,20}` (still disallowing `là`/`la`/`is`, whitespace, `:`, `=`), and allow up to 3 qualifier words before explicit `[:=]` on `pass`/`mk`/`pin` (per B2 below).
  - Anchor the end of the captured value in `CREDENTIAL_DIRECT_RE`, `CREDENTIAL_DIRECT_QUAL_RE`, and `SHORT_CRED_DIRECT_RE` with `(?![^\s"',;:=])(?!\s*[:=])` so mid-word backtracking past `:`/`=` is impossible.

### B2. Iter-3 Regression: `CREDENTIAL_SHORT_SEP_RE` Destroys Dates/Times and Drops Everyday Vietnamese `"mk ... là ..."` Scheduling Messages (`src/prefilter/redactor.ts`)
- **Location**: `src/prefilter/redactor.ts` lines 45–47 (`CREDENTIAL_SHORT_SEP_RE`).
- **Root Cause**: `CREDENTIAL_SHORT_SEP_RE` allows arbitrary 0–2 word qualifiers (`GEN_QUAL_2`) before `${SEP}` (which includes verbal `"là"` / `"la"` / `"is"`) on ambiguous short keywords (`pass`/`mk`/`pin`) and omits `${NOT_NON_SECRET}`. Because `"mk"` is everyday Vietnamese shorthand for `"mình"` ("I/me"), every natural sentence of the form `"mk <verb> là <time/date>"` is treated as a password assignment, overwriting the scheduling time or date with `[REDACTED_CREDENTIAL]`.
- **Independent Reproductions (`15/15` realistic Vietnamese scheduling messages corrupted; `6/15` silently dropped with `shouldExtract: false`)**:
  - **Dropped (`shouldExtract: false`, `INSUFFICIENT_SCHEDULE_SIGNALS`)**:
    - `"mk chắc là 8h30 mới tới họp"` -> `"mk chắc là [REDACTED_CREDENTIAL] mới tới họp"`
    - `"mk tưởng là thứ 5 họp chứ"` -> `"mk tưởng là [REDACTED_CREDENTIAL] 5 họp chứ"`
    - `"mk thấy lịch là thứ 5 họp nhé"` -> `"mk thấy lịch là [REDACTED_CREDENTIAL] 5 họp nhé"`
    - `"mk đoán là chiều nay họp"` -> `"mk đoán là [REDACTED_CREDENTIAL] nay họp"`
    - `"mk nghe là thứ 6 review đồ án"` -> `"mk nghe là [REDACTED_CREDENTIAL] 6 review đồ án"`
    - `"mk xác nhận là 10h họp nhé"` -> `"mk xác nhận là [REDACTED_CREDENTIAL] họp nhé"`
  - **Time/date destroyed before Gemini (`shouldExtract: true` with corrupted text)**:
    - `"mk nghĩ là mai 9h họp nhé"` -> `"mk nghĩ là [REDACTED_CREDENTIAL] 9h họp nhé"` (destroys `mai`)
    - `"mk nhớ là 8h30 sáng mai họp"` -> `"mk nhớ là [REDACTED_CREDENTIAL] sáng mai họp"` (destroys `8h30`)
    - `"mk hẹn là 10h sáng mai nhé"` -> `"mk hẹn là [REDACTED_CREDENTIAL] sáng mai nhé"` (destroys `10h`)
    - `"mk chốt là 15h chiều nay họp"` -> `"mk chốt là [REDACTED_CREDENTIAL] chiều nay họp"` (destroys `15h`)
    - `"mk đồng ý là 8h sáng mai họp"` -> `"mk đồng ý là [REDACTED_CREDENTIAL] sáng mai họp"` (destroys `8h`)
    - `"mk họp là 7h30 mai nhé"` -> `"mk họp là [REDACTED_CREDENTIAL] mai nhé"` (destroys `7h30`)
    - `"mk bảo là 14h chiều mai họp"`, `"mk tính là 19h tối nay đi ăn"`, `"mk báo là 9h sáng mai họp nhé"` (all destroy clock times).
  - **Percentage corruption**: `"pin máy là 15% rồi"` -> `"pin máy là [REDACTED_CREDENTIAL] rồi"`; `"pin còn là 20% thôi"` -> `"pin còn là [REDACTED_CREDENTIAL] thôi"`.
- **Impact**: Direct Iteration 3 functional regression violating Acceptance Criteria 1 & 2 (drops/corrupts everyday Vietnamese `"mk ... là ..."` scheduling messages).
- **Required Fix**:
  - Restrict arbitrary multi-word qualifiers (`GEN_QUAL_3`) on short ambiguous keywords (`pass`/`mk`/`pin`) to **explicit punctuation separators (`[:=]`)** (`(?:pass|mk|pin)${GEN_QUAL_3}(?:\s+(?:là|la|is)(?![\p{L}\p{N}_]))?\s*[:=]\s*`).
  - For verbal `"là"`/`"la"`/`"is"` WITHOUT `:`/`=` on `pass`/`mk`/`pin`, allow only explicit credential qualifiers (`DIRECT_CRED_QUAL`, not arbitrary Vietnamese verbs) AND enforce `${NOT_NON_SECRET}` (keeping `"mk là Pass@2026"`, `"mk zalo là Zalo@2026"`, `"pass wifi là Home@2026"`, `"pin là 4829"` redacted while preserving all 15 `"mk <verb> là <time/date>"` messages and `"pin máy là 15% rồi"` intact).

## 6. Non-Blocking Findings (Optional Hardening)
1. **NB1 (`src/prefilter/text-normalize.ts` lines 33–39)**: `safeSliceUtf16()` backs up to ANY unclosed `[REDACTED_` regardless of distance from `maxChars`, so a contrived message like `"[REDACTED_foo " + "a".repeat(1500)` slices down to `""` (`len: 0`, emitting an empty message in `ContextWindowResult`). Guarding with `end - openTokenIdx <= 24` prevents truncating unrelated text while still avoiding mid-placeholder cuts.
2. **NB2 (`src/prefilter/intent-filter.ts` lines 127–130)**: `evaluatePrefilterWindow()` checks `prior.shouldExtract || hasSignal(prior.signals, "event_action")` without checking `prior.reason !== "PAST_TENSE_ONLY"`, so `["hôm qua họp mệt quá", "9h"]` returns `shouldExtract: true`.
3. **NB3 (`src/prefilter/redactor.ts` lines 77–80)**: Niche account formats remain unmasked: numbered label with no space after colon (`TK1:1234 5678 9012`, `TK1:4111-2222-3333-4444`), 7–8 digit leading groups (`12345678 9012`), mixed space+hyphen (`1234 5678 9012-3456`), and tab-separated direct `redactSensitiveText("1234\t5678\t9012")` calls (already masked on all 3 pipeline paths because `normalizeWhitespace` runs first).
4. **NB4 (`src/prefilter/redactor.ts` line 196)**: File is at 196 lines (3 lines below the `< 200` cap); split regex constants into a dedicated sibling module (e.g., `src/prefilter/redactor-patterns.ts`) when applying B1–B2 fixes to keep every module cleanly `< 200` lines.

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (20 modules, 0 warnings), and 49/49 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports across 26 `src/` TS files. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | `plans/local-prefilter.md`, `evaluation-request.md`, `docs/*.md`, and all source/test/script files are `< 200` lines, pure LF, clear, and honest about offline scope. |
| 4. State Management | 5 | Canonical state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` cleanly (`valid: true`, `issues: []`). |
| 5. Verification Mechanisms | 2 | All 11 mandatory checks pass, latency is `~0.045ms/msg`, and all Iter-2 explicitly listed cases passed, but Iteration 3 introduced a severe regression in `CREDENTIAL_SHORT_SEP_RE` corrupting 15/15 and dropping 6/15 everyday `"mk <verb> là <time/date>"` scheduling messages (B2) and still leaks passwords verbatim via `QUAL_WORD` + `CREDENTIAL_DIRECT_*` backtracking on `Wi-Fi:`, `wifi 5G:`, `e-mail:`, `Office365:`, `wifi tầng 2:`, `phòng 2:`, `admin1:`, and `pass phòng họp zoom:` (B1). |
| 6. Scope Control | 5 | Strictly scoped to `local-prefilter`; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean Iter-3 retry/submit/handoff lifecycle with invariant bound `snapshotHash` (`sha256:98daa1b36966a76ba84fc902d879ac245f49ed3801c23b7ba4d201326c527e49`, `147` files). |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation followed strictly (`makerHistoryIncluded: false`); immutable `iter-1` & `iter-2` artifacts preserved; verdict applied via `npx harness gate` with bounded 3-iteration escalation respected. |
| 9. Evidence Quality | 5 | Concrete paths, all 9 prefilter test names reproduced verbatim, verbatim `snapshotHash`/`fileCount`/`gitHead`, accurate 46-file hygiene & command summaries, and honest `NOT_RUN` Chrome MV3 disclosure (`SPECIFIC`). |

## 8. Next Action (Human Escalation — Retry Budget 3/3 Exhausted)
- Iteration 3 of 3 failed the V2 quality gate; `npx harness gate` transitions `local-prefilter` to **escalated** (`status: "failed"`) per Harness V2 bounded-retry policy.
- Escalate to the Human to authorize a targeted follow-up run fixing **B1** (`QUAL_WORD` alphanumeric/hyphen support + token-end anchor preventing backtracking past `:`/`=`) and **B2** (splitting `CREDENTIAL_SHORT_SEP_RE` explicit `[:=]` vs verbal `là` with `DIRECT_CRED_QUAL` + `NOT_NON_SECRET`), plus optional **NB1–NB4** (including splitting regex constants under `< 200` lines).
