# Independent Evaluation Report — `local-prefilter` (Iteration 5)

## 1. Binding & Integrity Verification
- **featureId**: `local-prefilter` (`Vietnamese Pre-Filter, Mandatory Redactor & Context Window`)
- **runId**: `run-20261203173755-8f154ad1` (human-authorized follow-up run, strictly scoped to Iter-4 B1–B2)
- **iteration**: `5` (`local-prefilter-iter-5`)
- **evaluatedAt**: `2026-12-03T17:50:00.000Z`
- **evaluatedBy**: `evaluator` (fresh context, zero Maker history)
- **snapshotHash**: `sha256:bdbed9d04416c2097346c7fa6ea2dcd94213c577a043d8dd60cd96ca36de3017` (`148` files; independently verified verbatim via `npx harness snapshot --json`)
- **gitHead**: `7b189c8a86b3c0110a3e5075eab6ce632a66b990` (independently verified verbatim via `git rev-parse HEAD`)
- **scopeCheck**: `inScope: true`, `violations: []`, `approvedExpansions: []`
- **harnessVerify**: `valid: true`, `issues: []`, `activeFeatureId: "local-prefilter"`, `activePhase: "awaiting_review"`
- **reportPath**: `evaluations/evaluation-report-local-prefilter-iter-5.md`
- **recordPath**: `evaluations/evaluation-record-local-prefilter-iter-5.json`

## 2. Verdict Summary
- **Verdict**: **PASS**
- **Rubric Average**: **4.89 / 5.00** (Min Score: **4** on `verificationMechanisms`; Evidence Quality: **5 / SPECIFIC**)
- **Blocking Issues**: **0**
- **Non-Blocking Issues**: **3** (`NB1` narrow regex-boundary edge cases observed in adversarial probing, `NB2` human-deferred Iter-4 NB1, `NB3` human-deferred Iter-3 NB1–NB3)
- **Automatic FAIL Triggers**: **0**

> Iteration 5 cleanly resolved both Iteration 4 blocking regressions (**B1** `HH:MM` clock times + ISO-8601 timestamps + multi-message `["mai họp lúc mấy giờ?", "mk 15:30"]` and **B2** all 7/7 parenthesized/bracketed meeting passwords plus 13 additional bracket/brace/quote/punctuation variants) and fixed the Iter-4 **NB2** test-name transcription slip in `evaluation-request.md`, while preserving all prior Iter-1..Iter-4 invariants, passing all 11 mandatory verification commands with exit `0` (`49/49` deterministic offline tests across `11` files, `0` skipped), maintaining strict static hygiene (`over200=0`, `0` CR bytes across all 61 checked files and all `evaluations/` artifacts, `0` `any`, named exports only, `0` circular imports across 27 `src/` TS files, `100755` executable bits on `.sh` scripts), and keeping immutable `iter-1..iter-4` evaluation artifacts untouched.

## 3. Independent Verification Commands Executed

| Command | Exit | Status | Mandatory | Observed Output Summary |
| --- | ---: | --- | --- | --- |
| `npx harness snapshot --json` | 0 | PASS | Yes | `snapshotHash: sha256:bdbed9d04416c2097346c7fa6ea2dcd94213c577a043d8dd60cd96ca36de3017`, `fileCount: 148`, `gitHead: 7b189c8a86b3c0110a3e5075eab6ce632a66b990` |
| `npx harness verify --json` | 0 | PASS | Yes | `valid: true`, `issues: []`, `activeFeatureId: local-prefilter`, `activePhase: awaiting_review` |
| `npx harness scope-check --json` | 0 | PASS | Yes | `inScope: true`, `violations: []`, `approvedExpansions: []` |
| `npm run check` | 0 | PASS | Yes | `tsc --noEmit` exited 0 with 0 errors under strict ESM TypeScript config |
| `npm run build` | 0 | PASS | Yes | `vite build` (v8.4.1) exited 0, 20 modules transformed, 0 warnings, 208ms |
| `npx vitest run --reporter=verbose` (`npm test`) | 0 | PASS | Yes | 11 test files passed, 49/49 passed, 0 failed, 0 skipped; all 9/9 prefilter test names in `evaluation-request.md` reproduced verbatim |
| `bash init.sh` (via Git Bash) | 0 | PASS | Yes | Passed: 27 \| Failed: 0 \| Skipped: 1 (optional lint) \| N/A: 0 |
| `bash tools/audit-harness.sh .` (via Git Bash) | 0 | PASS | Yes | Passed: 35 \| Failed: 0 (all 6 subsystems verified) |
| `bash tools/ci-verify.sh --static .` (via Git Bash) | 0 | PASS | Yes | Passed: 12 \| Failed: 0 (executable scripts `100755`, `bash -n`, LF endings, workflow YAML) |
| `bash tools/ci-verify.sh --state .` (via Git Bash) | 0 | PASS | Yes | Passed: 2 \| Failed: 0 (`audit-harness.sh` and `harness verify`) |
| `npx harness bootstrap --verify-only --json` | 0 | PASS | Yes | `ok: true`, `pass: 27`, `fail: 0`, `skip: 1`, `na: 0` |

## 4. Code Inspection, Static Hygiene & Adversarial Verification Audit
- **Files inspected**: `src/prefilter/text-normalize.ts` (47 lines), `src/prefilter/redactor-patterns.ts` (105 lines), `src/prefilter/redactor.ts` (137 lines), `src/prefilter/intent-filter.ts` (140 lines), `src/prefilter/context-window.ts` (192 lines), `src/prefilter/pipeline.ts` (154 lines), `tests/local-prefilter-intent.test.ts` (126 lines), `tests/local-prefilter-redactor.test.ts` (172 lines), `tests/local-prefilter-window-and-pipeline.test.ts` (127 lines), `plans/local-prefilter.md` (25 lines), `evaluation-request.md` (46 lines), `feature_list.json`, `loop-state.md`, `.harness/runtime-state.json`, `docs/{ARCHITECTURE,PRODUCT,RELIABILITY}.md`, and immutable prior reports (`iter-3`, `iter-4`).
- **Static hygiene invariants**:
  - `over200 = []` across 61 checked files (`src/`, `tests/`, `docs/`, `plans/`, `tools/`, `init.sh`, root human docs); 47 files in `src/, tests/, docs/, plans/` (max core file `src/domain/storage-repo.ts` at 193 logical lines / 194 split-by-`\n` lines; all strictly `< 200`).
  - `crFiles = []`, `evalCrFiles = []` (`0` CR bytes across all source, test, doc, script, and immutable evaluation files; `iter-1..iter-4` artifacts untouched).
  - `anyHits = []` (`0` uses of `any`); `defaultExports = []` (named exports only); `cycles = []` (`0` circular imports across 27 `src/` TS files); `.sh` git index modes all `100755`.
- **Iter-4 B1 Resolution Verified (`src/prefilter/redactor-patterns.ts` line 15)**:
  - `QUAL_WORD` now includes `(?!\d{4}-\d{2}-\d{2}T)(?!(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:am|pm)?(?![A-Za-z0-9]))`.
  - **26/26** Iter-4 reported single-message scheduling probes (`"mk 15:30 mai họp nhé"`, `"mk 15:30 họp nhé"`, `"mk lúc 09:00 đến họp nhé"`, `"mk dời sang 14:30 đi"`, `"mk đặt lịch 16:45 nhé"`, `"pin sạc tới 15:30 họp nhé"`, `"gửi mật khẩu lúc 15:30 họp nhé"`, `"nhớ đổi password lúc 09:00 sáng mai"`, `"mk họp 2026-12-15T15:30:00+07:00 nhé"`, `"mk hẹn 2026-12-15 15:30 nhé"`, `"pass deadline 17:00 mai nộp nhé"`, etc.) plus extra clock/ISO variations (`"mk 08:00-09:00 mai họp nhé"`, `"mk 9:05am mai họp nhé"`, `"mk 15:30:00 mai họp nhé"`, `"mk (15:30) mai họp nhé"`, `"mk họp 2026-12-15T15:30:00.123+07:00 nhé"`, `"mk hẹn 2026-12-15 15:30:00+07:00 nhé"`, `"mk hẹn 2026-12-15 15:30:00.500Z nhé"`, fullwidth `"ｍｋ　１５：３０　mai họp nhé"`, zero-width `"m\u200Bk 15:30 mai họp nhé"`) pass `prepareAutomaticExtraction` with `shouldExtract: true`, `redactionCount: 0`, and verbatim text preserved.
  - Multi-message follow-up `["mai họp lúc mấy giờ?", "mk 15:30"]` passes cleanly (`shouldExtract: true`, `redactionCount: 0`, `messages[1].text === "mk 15:30"`).
  - **14/14** direct ISO-8601 and clock-time redactor probes (`"password reset 2026-12-15T09:00:00+07:00"`, `"token expires 2026-12-15T09:00:00+07:00"`, `"token expires 2026-12-15T09:00:00Z"`, `"api key expires 2026-12-15T23:59:59+07:00"`, `"mật khẩu hết hạn 15:30"`, `"mk 15:30"`, `"pass 09:00"`, `"mk lúc 08:30:00"`, `"mk 08:30am"`, `"mk 23:59"`) stay completely intact (`redactionCount: 0`).
  - Numbered credential qualifiers (`"mật khẩu phòng 2: Room2Pass!9"`, `"mật khẩu phòng 2:0000"`, `"mật khẩu phòng 2:889900"`, `"mật khẩu phòng 12:3456"`, `"mật khẩu phòng 12:34ab"`, `"mật khẩu wifi 5G: Office5G@2026"`, `"password admin1: Admin1@2026"`, `"api key gemini 2: MyGeminiKey123"`) remain redacted cleanly (`count: 1`, `idemCount: 0`).
- **Iter-4 B2 Resolution Verified (`src/prefilter/redactor-patterns.ts` lines 25, 30, 35, 41, 62)**:
  - `TOKEN_END_GUARD` and separated/direct-qualifier value classes now exempt closing delimiters `)]}`.
  - **20/20** parenthesized/bracketed/braced meeting probes — including all **7/7** Iter-4 B2 cases (`"(pass wifi HomeWifi88)"`, `"(mk là Pass@2026)"`, `"(pass Admin@999)"`, `"(mk zalo là Zalo@2026)"`, `"[mk là Pass@2026]"`, `"(mật khẩu wifi 5G Office5G@2026)"`, `"(password phòng 2 Room2Pass!9)"`) plus `{mk là Pass@2026}`, `(mật khẩu: Pass@2026)`, `(mật khẩu wifi 5G: Office5G@2026)`, `[pass phòng 2: Room2Pass!9]`, `(token: MySecretToken123)`, `(api key gemini 2: MyGeminiKey123)`, `(mật khẩu wifi secretword)`, `(pin 4829)`, `(pin là 4829)`, `(pass wifi HomeWifi88).`, `(mk là Pass@2026)!`, `(mật khẩu: "Pass@2026")`, `(otp: 482910)`, fullwidth `（pass wifi HomeWifi88）`, zero-width `(p\u200Bass wifi HomeWifi88)`, and quoted `(pass wifi "HomeWifi88")` / `(mk là 'Pass@2026')` — redact cleanly on `prepareAutomaticExtraction` with `0` leaks, intact labels/brackets, and `idemCount: 0`.
- **All Prior Invariants, Mandatory No-Disable Contract & Performance Verified**:
  - **10/10** Iter-3 B1 qualifier cases, **15/15** Iter-3 B2 `mk <verb> là` cases, **5/5** `pin %` vs `pin 4829` cases, and combined multi-category payload across all 3 sources (`automatic`, `context_menu`, `manual_input`) verified with `0` leaked secrets and intact `mk 15:30` + ISO timestamp; no disable/opt-out parameter exists on exported redactor/pipeline functions (`redactSensitiveText`, `redactChatMessages`, `prepareAutomaticExtraction`, `prepareContextMenuExtraction`, `prepareManualExtraction`).
  - Cross-chat mixing throws `CrossChatMixingError`; pre-truncation redaction on `SingleChatWindowBuffer` (`1,500`-char boundary with `(pass wifi HomeWifi88)`) leaks `0` chars and stays idempotent (`truncReRedact: 0`).
  - Benchmark: 1,000 iterations of `redactSensitiveText` + `evaluateVietnameseIntent` = `167.58ms` (`~0.1676ms/msg`, well below `< 10ms` target); 4 adversarial ReDoS inputs (`1,200–1,800` chars) completed in `0.09–1.32ms`.

## 5. Blocking Issues
- None (`0` blocking issues).

## 6. Non-Blocking Findings (Optional Future Hardening)
1. **NB1 (New — `src/prefilter/redactor-patterns.ts` lines 15, 26–27, 30, 35, 41, 62)**: Narrow multi-condition regex-boundary edge cases observed in adversarial probing (none regress Iter-4 B1/B2):
   - `SKIP_LABELED_LONG` / `SKIP_LABELED_SHORT` (lines 26–27) lack the `HH:MM` clock-time guard from `QUAL_WORD`, so an unpunctuated, purely alphanumeric password appearing 1–4 words *before* an unpunctuated `HH:MM` clock time (e.g., `"mật khẩu wifi HomeWifi88 15:30 họp nhé"`, `"pass Admin999 lúc 15:30"`, `"PIN 4829 lúc 15:30"`) skips direct redaction (whereas any `:`, `=`, `,`, `()`, `là`, special character `@`/`!`, Vietnamese `15h30`, or time-first ordering masks cleanly; updating `SKIP_LABELED_LONG` will also require adding time-preposition stopwords such as `lúc` to `CREDENTIAL_DIRECT_QUAL_RE` so `"gửi mật khẩu lúc 15:30 họp nhé"` and `"gửi mật khẩu lúc 9h họp nhé"` stay unredacted).
   - Excluding `)]}` in `CREDENTIAL_LONG_SEP_RE` splits a password containing an unmatched closing parenthesis (`"mật khẩu: Pass)123"` -> `"[REDACTED_CREDENTIAL])123"`), and a no-space numbered room prefix immediately followed by a 2-digit minute + symbol (`"mật khẩu phòng 12:34@9"`, without space after `:`) hits `QUAL_WORD`'s clock lookahead (spaced `"mật khẩu phòng 12: 34@9"` redacts cleanly).
   - Non-standard hybrid formats `"mk 15:30h mai họp nhé"` and `"mk hẹn 2026-12-15 15:30Z nhé"` still trigger `:` matching (standard `15:30`, `15h30`, `2026-12-15T15:30:00Z`, `2026-12-15T15:30:00+07:00`, `2026-12-15 15:30:00+07:00` remain intact).
2. **NB2 (Human-Deferred from Iter-4 NB1 — `src/prefilter/redactor-patterns.ts`)**: Dotted/underscored qualifiers (`wifi 2.4G:`, `Wi-Fi_2:`, `office.365:`), verbal/direct `pass`/`mk` with `zoom`/`wifi 5G` without `:`, 5-word qualifier before `:`, and benign `"nhớ mang mật khẩu wifi mai 9h họp"` / `"gửi mật khẩu lúc 9h họp nhé"` redacting `"mai"`/`"lúc"`.
3. **NB3 (Human-Deferred from Iter-3 NB1–NB3)**: `safeSliceUtf16()` unbounded `[REDACTED_` rollback (`src/prefilter/text-normalize.ts:33-39`), `evaluatePrefilterWindow()` missing `prior.reason !== "PAST_TENSE_ONLY"` guard (`src/prefilter/intent-filter.ts:127-130`), and niche bank formats (`TK1:1234 5678 9012`, `12345678 9012`, `1234 5678 9012-3456`, direct tab-separated `redactSensitiveText`).

## 7. Rubric Scores

| Criterion | Score (1-5) | Rationale |
| --- | :---: | --- |
| 1. Build & Compile | 5 | `tsc --noEmit`, `vite build` (20 modules, 0 warnings, 208ms), and 49/49 tests exit 0; strict TS, 0 `any`, named exports only, 0 circular imports across 27 `src/` TS files. |
| 2. Harness Completeness | 5 | All 6 subsystems and V2 runtime boundaries remain intact and verified (`audit-harness.sh` 35/0, `ci-verify.sh` static 12/0 & state 2/0, `bootstrap --verify-only` 27/0). |
| 3. Documentation Quality | 5 | `plans/local-prefilter.md`, `evaluation-request.md`, `docs/*.md`, and all 61 checked source/test/script/doc files are `< 200` lines, pure LF, accurate, and honest about offline scope. |
| 4. State Management | 5 | Canonical state (`feature_list.json`, `.harness/runtime-state.json`) and `loop-state.md` pass `harness verify --json` cleanly (`valid: true`, `issues: []`). |
| 5. Verification Mechanisms | 4 | All 11 mandatory checks pass, Iter-4 B1 and B2 are fully resolved with strong deterministic regression coverage in `tests/local-prefilter-redactor.test.ts`, and latency/ReDoS probes pass (`~0.168ms/msg`); 1-point deduction for narrow non-blocking regex-boundary edge cases documented in NB1–NB3. |
| 6. Scope Control | 5 | Strictly scoped to Iter-4 B1–B2 in `src/prefilter/redactor-patterns.ts` and `tests/local-prefilter-redactor.test.ts` per explicit human directive; `harness scope-check --json` reports `inScope: true`, `violations: []`. |
| 7. Session Lifecycle | 5 | Clean `start -> implementing -> self_verifying -> checkpointed -> awaiting_review` lifecycle with invariant bound `snapshotHash` (`sha256:bdbed9d04416c2097346c7fa6ea2dcd94213c577a043d8dd60cd96ca36de3017`, `148` files). |
| 8. Maker-Checker Loop | 5 | Fresh-context Evaluator isolation followed strictly (`makerHistoryIncluded: false`); immutable `iter-1..iter-4` artifacts preserved untouched; verdict applied strictly via `npx harness gate`. |
| 9. Evidence Quality | 5 | Concrete file paths, all 9/9 exact Vitest prefilter test names reproduced verbatim (resolving Iter-4 NB2), verbatim `snapshotHash`/`fileCount`/`gitHead`, all command outputs independently reproduced, and honest `NOT_RUN` Chrome MV3 disclosure (`SPECIFIC`). |

## 8. Next Action
- Apply `PASS` verdict strictly via `npx harness gate evaluations/evaluation-record-local-prefilter-iter-5.json --json`.
- Update `evaluatorNotes` on `local-prefilter` in `feature_list.json` and update `loop-state.md`, then confirm `npx harness verify --json` passes.
- Maker proceeds with Step 9 completion handoff (`progress.md`, `session-handoff.md`, `clean-state-checklist.md`, remove transient `evaluation-request.md`, `npx harness events --archive`, `npx harness context --persist`, clean commit).
