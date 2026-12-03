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
