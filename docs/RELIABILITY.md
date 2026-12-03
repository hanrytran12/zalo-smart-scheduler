# Reliability & Observability — zalo-smart-scheduler

> Verification, testing tiers, crash recovery, privacy-safe observability, and CI guarantees for `zalo-smart-scheduler`.

## 1. Operational & Harness Guarantees
- **Read-Only Bootstrap**: `bash init.sh` verifies repo hygiene and runs mandatory `npm run check` and `npm test` without mutating dependencies (`bash init.sh --setup` runs lockfile-pinned `npm ci`).
- **Crash Recovery**: Run `npx harness recover --json` after interrupted development sessions to clear stale locks and reconcile torn Harness state without discarding uncommitted code.
- **Audit Trail**: Redacted JSONL Harness lifecycle events live under `.harness/events/` and are archived via `npx harness events --archive --json`.
- **CI Gate**: `.github/workflows/harness-ci.yml` independently runs static LF/shell/YAML hygiene, `npm run check`, `npm test`, `bash init.sh`, `npx harness bootstrap --verify-only --json`, `tools/audit-harness.sh`, and `npx harness verify --json` on Linux and Windows.

## 2. Deterministic Offline CI vs. Optional Live Evaluation
- **Mandatory Offline Suite (`npm test`)**: 100% deterministic and offline using synthetic fixtures, in-memory `chrome.*` fakes, mocked `fetch`, and `jsdom`. Mocked Chrome tests verify contract behavior honestly and never substitute for real browser verification. Security, privacy, concurrency, and idempotency tests are P0 requirements of their owning feature.
- **Optional Live Evaluation (Manual / Opt-In)**: Evaluates synthetic Vietnamese golden fixtures against real Gemini API to calibrate the `0.65` confidence heuristic and observe real latency (`p95 < 3s` runtime target, never a hard CI gate). Real user conversations are prohibited in default live evaluation.
- **Real Chrome MV3 Verification**: Unpacked `dist/` verification in real Google Chrome (manifest load, `setAccessLevel`, SW restart, Shadow DOM, `isTrusted`) is marked `NOT_RUN` until executed in an environment with Chrome unpacked loading access.

## 3. Extension Resilience & Privacy-Safe Observability
- **Bounded Budgets**: Gemini `10s`/attempt, `<= 2` total HTTP attempts (`18s` wall-clock cap), `0` retries on `400`/`401`/`403`/`429`/`MAX_TOKENS`; Calendar `8s`/request with single `401` token refresh retry; shared rate limit `10` HTTP attempts / `60s` including retries.
- **Fail-Closed Startup & Recovery**: On SW boot, `TrustedStorageBarrier` enforces `TRUSTED_CONTEXTS` on `chrome.storage.local` (failing closed on rejection), reaps stale `Extracting` entries (`> 30s`), and reconciles `saving` writes only when `AccountBinding` is `verified` and matches `(providerAccountId, calendarId, authEpochId)`—preserving `unknown_external_outcome` whenever external write outcome cannot be proven.
- **Zero Sensitive Logging (`src/domain/logger.ts`)**: Strict allowlist logs only `{ timestampIso, correlationId, stage, source, status, errorCode, latencyMs, attemptCount }` and scrubs credential patterns—never raw chat messages, `sourceSnippet`, API keys, or OAuth tokens.
