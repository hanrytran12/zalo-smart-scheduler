# Quality Document — zalo-smart-scheduler

> Tracks verified milestones, automated checks, and Maker-Checker evaluations for `zalo-smart-scheduler`.

## Baseline Verification
- **Harness Runtime**: `antigravity-harness` V2 (`npx harness verify --json`)
- **Mandatory Local Gates**: `npm run check`, `npm test`, `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh .`
- **CI Enforcement**: `.github/workflows/harness-ci.yml` (`ubuntu-latest` + `windows-latest`, least-privilege `contents: read`)

## Verified Feature Score Summary
| Feature ID | Passing Iteration | Avg Score | Min / Evidence | Evaluation Report |
|------------|-------------------|-----------|----------------|-------------------|
| *(pending)* | — | — | — | — |
