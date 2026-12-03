# Quality Document — zalo-smart-scheduler

> Tracks verified milestones, automated checks, and Maker-Checker evaluations for `zalo-smart-scheduler`.

## Baseline Verification
- **Harness Runtime**: `antigravity-harness` V2 (`npx harness verify --json`)
- **Mandatory Local Gates**: `npm run check`, `npm run build`, `npm test`, `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh .`
- **CI Enforcement**: `.github/workflows/harness-ci.yml` (`ubuntu-latest` + `windows-latest`, least-privilege `contents: read`)

## Verified Feature Score Summary
| Feature ID | Passing Iteration | Avg Score | Min / Evidence | Evaluation Report |
|------------|-------------------|-----------|----------------|-------------------|
| `initial-setup` | `initial-setup-iter-1` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-initial-setup-iter-1.md` |
| `domain-contracts` | `domain-contracts-iter-3` | `4.89 / 5.00` | `4` / `4 (SPECIFIC)` | `evaluations/evaluation-report-domain-contracts-iter-3.md` |
| `local-prefilter` | `local-prefilter-iter-5` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-local-prefilter-iter-5.md` |
| `gemini-extractor` | `gemini-extractor-iter-1` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-gemini-extractor-iter-1.md` |
| `calendar-client` | `calendar-client-iter-2` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-calendar-client-iter-2.md` |
| `zalo-dom-observer` | `zalo-dom-observer-iter-2` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-zalo-dom-observer-iter-2.md` |
| `extension-runtime` | `extension-runtime-iter-3` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-extension-runtime-iter-3.md` |
| `e2e-hardening` | `e2e-hardening-iter-2` | `4.89 / 5.00` | `4` / `5 (SPECIFIC)` | `evaluations/evaluation-report-e2e-hardening-iter-2.md` |

## Completion Status
- **All 8/8 V1 features** passed independent Harness V2 evaluation gates offline (`103/103` Vitest tests across `28` files, deterministic MV3 builds).
- **Unverified Offline (`NOT_RUN`)**: Real Chrome unpacked `dist/` execution and live Gemini/Google OAuth network calls (manual checklist in `README.md`).
