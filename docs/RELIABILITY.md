# Reliability & Observability — zalo-smart-scheduler

> Verification, crash recovery, secret redaction, and CI guarantees for `zalo-smart-scheduler`.

## Operational Guarantees
- **Read-Only Bootstrap**: `bash init.sh` verifies repo hygiene and runs mandatory `check`/`test` without mutating dependencies (`bash init.sh --setup` runs lockfile-pinned `npm ci`).
- **Crash Recovery**: Run `npx harness recover --json` after interrupted sessions to clear stale locks and reconcile torn state without discarding uncommitted code.
- **Audit Trail**: Redacted JSONL lifecycle events are recorded under `.harness/events/` and archived via `npx harness events --archive --json`.
- **CI Gate**: `.github/workflows/harness-ci.yml` independently validates static hygiene, tests, bootstrap, and bound PASS integrity on Linux and Windows.
