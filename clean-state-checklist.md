# Clean State Checklist

> Verify every applicable item before committing or handing off a completed feature.

## Build & Verification
- [ ] `npm run check` and `npm test` pass with zero errors
- [ ] `bash init.sh` exits 0 (read-only verification)
- [ ] `bash tools/audit-harness.sh .` exits 0
- [ ] `bash tools/ci-verify.sh --static .` and `bash tools/ci-verify.sh --state .` exit 0
- [ ] `npx harness verify --json` reports `valid: true`

## Maker-Checker & Scope
- [ ] Independent Evaluator `PASS` report and bound JSON record committed under `evaluations/`
- [ ] `feature_list.json` authorized `status = "pass"`, `verifiedBy = "evaluator"` via `npx harness gate`
- [ ] Transient `evaluation-request.md` removed and completed events archived (`npx harness events --archive --json`)
- [ ] `progress.md`, `session-handoff.md`, `loop-state.md`, and `quality-document.md` updated (< 200 lines, pure LF)
- [ ] `git status` is clean with zero committed secrets or temporary artifacts
