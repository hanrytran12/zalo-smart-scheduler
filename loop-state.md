# Loop State

> Tracks Maker-Checker loop iterations for `zalo-smart-scheduler`.

## Current Feature
- ID: e2e-hardening
- Name: Fixture Integration Tests, MV3 Security Audit & Golden Eval
- Status (pending/pending-review/pass/failed): pass
- Active Role: generator

## Iteration History
- **`initial-setup` Iter 1 (`initial-setup-iter-1`)**: **PASS** (Avg `4.89/5`, `evaluations/evaluation-report-initial-setup-iter-1.md`)
- **`domain-contracts` Iter 1–3**: **PASS** on Iter 3 (Avg `4.89/5`, `evaluations/evaluation-report-domain-contracts-iter-3.md`)
- **`local-prefilter` Iter 1–5**: **PASS** on Iter 5 (Avg `4.89/5`, `evaluations/evaluation-report-local-prefilter-iter-5.md`)
- **`gemini-extractor` Iter 1 (`gemini-extractor-iter-1`)**: **PASS** (Avg `4.89/5`, `evaluations/evaluation-report-gemini-extractor-iter-1.md`)
- **`calendar-client` Iter 1–2**: **PASS** on Iter 2 (Avg `4.89/5`, `evaluations/evaluation-report-calendar-client-iter-2.md`)
- **`zalo-dom-observer` Iter 1–2**: **PASS** on Iter 2 (Avg `4.89/5`, `evaluations/evaluation-report-zalo-dom-observer-iter-2.md`)
- **`extension-runtime` Iter 1–3 (`run-20261203200728-9116f2f4`)**: **PASS** on Iter 3 (Avg `4.89/5`, `evaluations/evaluation-report-extension-runtime-iter-3.md`)
- **`e2e-hardening` Iter 1 (`run-20261203214248-843f01de`, `e2e-hardening-iter-1`)**: **FAIL** at `2026-12-03T22:06:57.023Z` (Avg `4.33/5`, Min `2` on `documentationQuality`, Evidence `4/SPECIFIC`, `2` blocking, `1` non-blocking).
  - Report: `evaluations/evaluation-report-e2e-hardening-iter-1.md`
  - Record: `evaluations/evaluation-record-e2e-hardening-iter-1.json`
  - Blocking `B1`: `README.md:27` documents `node --import tsx src/eval/live-eval-cli.ts` (`tsx` undeclared in `package.json`; `--experimental-strip-types` also fails on `.js` ESM specifiers), leaving `src/eval/live-eval-cli.ts` unrunnable from CLI.
  - Blocking `B2`: `tests/e2e-hardening-integration.test.ts` omits `OptionsApp` wiring, scroll-up suppression, `SuggestionCardController` Shadow DOM save interaction, `parseContentPushMessage` push routing, and `data-testid="chat-header-title"` selector required by `plans/e2e-hardening.md` AC 1.
  - Non-blocking `NB1`: `tests/e2e-hardening-security-audit.test.ts:112` cycle resolver misses `.tsx` edges.
- **`e2e-hardening` Iter 2 (`run-20261203214248-843f01de`, `e2e-hardening-iter-2`)**: **PASS** at `2026-12-03T22:22:40.152Z` (Avg `4.89/5`, Min `4` on `verificationMechanisms`, Evidence `5/SPECIFIC`, `0` blocking, `1` non-blocking `NB1`), applied via `npx harness gate`.
  - Report: `evaluations/evaluation-report-e2e-hardening-iter-2.md`
  - Record: `evaluations/evaluation-record-e2e-hardening-iter-2.json`
  - Verified resolution of Iter-1 `B1` (`runLiveEvalCli()` + Vite SSR command in `README.md:27` + subprocess test), `B2` (`OptionsApp`, `data-testid="chat-header-title"`, scroll-up suppression, `parseContentPushMessage`, closed Shadow DOM card save), and `NB1` (`.tsx`/`.mts`/side-effect cycle traversal), plus carried-forward `N1` across compiled SW + IIFE bundles and `103/103` offline tests.
  - Non-blocking `NB1`: `tests/e2e-hardening-golden-eval.test.ts:115` uses `node_modules/.cache-bad-eval.json` (cleaned in `finally`) instead of `os.tmpdir()`. Real Chrome MV3 unpacked loading and live Gemini/Google Calendar APIs remain `NOT_RUN` offline.

## Next Action
- Step 9 clean-state handoff complete for `e2e-hardening` (`8/8` V1 features `pass` offline; real Chrome MV3 unpacked checklist ready in `README.md`).
