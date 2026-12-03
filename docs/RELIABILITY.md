# Reliability & Observability — zalo-smart-scheduler

> Verification, testing tiers, crash recovery, privacy-safe observability, and CI guarantees for `zalo-smart-scheduler`.

## 1. Operational & Harness Guarantees
- **Read-Only Bootstrap**: `bash init.sh` verifies repo hygiene and runs mandatory `npm run check` and `npm test` without mutating dependencies (`bash init.sh --setup` runs lockfile-pinned `npm ci`).
- **Crash Recovery**: Run `npx harness recover --json` after interrupted development sessions to clear stale locks and reconcile torn Harness state without discarding uncommitted code.
- **Audit Trail**: Redacted JSONL Harness lifecycle events live under `.harness/events/` and are archived via `npx harness events --archive --json`.
- **CI Gate**: `.github/workflows/harness-ci.yml` independently runs static LF/shell/YAML hygiene, `npm run check`, `npm test`, `bash init.sh`, `npx harness bootstrap --verify-only --json`, `tools/audit-harness.sh`, and `npx harness verify --json` on Linux and Windows.

## 2. Deterministic Offline CI vs. Optional Live Evaluation
- **Mandatory Offline Suite (`npm test`)**: 100% deterministic and offline using synthetic fixtures, in-memory `chrome.*` fakes, mocked `fetch`, and `jsdom`. Security, privacy, concurrency, and idempotency tests are P0 requirements of their owning feature—never deferred solely to `e2e-hardening`.
- **Optional Live Evaluation (Manual / Opt-In)**: Evaluates synthetic Vietnamese golden fixtures against real Gemini API to calibrate the `0.65` confidence heuristic and observe real latency (`p95 < 3s` runtime target, never a hard CI gate). Real user conversations are prohibited in default live evaluation.
- **Real Chrome MV3 Verification**: Unpacked `dist/` verification in real Google Chrome (manifest load, `setAccessLevel`, SW restart, Shadow DOM, `isTrusted`) is scheduled in Feature 08 (`e2e-hardening`) and marked `NOT_RUN` until executed.

## 3. Extension Resilience & Privacy-Safe Observability
- **Bounded Budgets**: Gemini `10s`/attempt, `<= 2` total HTTP attempts (`18s` wall-clock cap), `0` retries on `400`/`401`/`403`/`429`/`MAX_TOKENS`; Calendar `8s`/request with single `401` token refresh retry; shared rate limit `10` HTTP attempts / `60s` including retries.
- **MV3 Restart Recovery**: On SW boot, re-apply `TRUSTED_CONTEXTS` on `chrome.storage.local`, reap stale `Extracting` entries (`> 30s`), and reconcile account-matched `saving` writes via `GET /events/{id}`.
- **Zero Sensitive Logging**: Structured diagnostic events log only `{ correlationId, stage, source, status, errorCode, latencyMs }`—never raw chat messages, `sourceSnippet`, API keys, or OAuth tokens.
