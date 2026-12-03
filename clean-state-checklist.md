# Clean State Checklist

> Verify every applicable item before committing or handing off a completed feature.

## Build & Verification
- [x] `npm run check` and `npm test` pass with zero errors
- [x] `bash init.sh` exits 0 (read-only verification)
- [x] `bash tools/audit-harness.sh .` exits 0
- [x] `bash tools/ci-verify.sh --static .` and `bash tools/ci-verify.sh --state .` exit 0
- [x] `npx harness verify --json` reports `valid: true`

## Maker-Checker & Scope
- [x] Independent Evaluator `PASS` report and bound JSON record committed under `evaluations/`
- [x] `feature_list.json` authorized `status = "pass"`, `verifiedBy = "evaluator"` via `npx harness gate`
- [x] Transient `evaluation-request.md` removed and completed events archived (`npx harness events --archive --json`)
- [x] `progress.md`, `session-handoff.md`, `loop-state.md`, and `quality-document.md` updated (< 200 lines, pure LF)
- [x] `git status` is clean with zero committed secrets or temporary artifacts
