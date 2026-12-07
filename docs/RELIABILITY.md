# Reliability & Verification — zalo-smart-scheduler

> Verification, testing tiers, privacy-safe observability, and CI guarantees for `zalo-smart-scheduler`.

## 1. CI & Quality Gates
- **GitHub Actions CI (`.github/workflows/ci.yml`)**: Runs on `ubuntu-latest` and `windows-latest` with `contents: read` permissions:
  - Lockfile-pinned install (`npm ci`)
  - Pure LF line-ending check across `src/`, `tests/`, and `.github/workflows/ci.yml`
  - Strict TypeScript check (`npm run check`)
  - Production MV3 bundle build (`npm run build`)
  - Offline test suite & standalone MV3 security/hygiene audit (`npm test`, including `tests/e2e-hardening-security-audit.test.ts`)

## 2. Deterministic Offline CI vs. Optional Live Evaluation
- **Mandatory Offline Suite (`npm test`)**: 100% deterministic and offline using synthetic fixtures, in-memory `chrome.*` fakes, mocked `fetch`, and `jsdom`. Mocked Chrome tests verify contract behavior honestly and never substitute for real browser verification. Security, privacy, concurrency, and idempotency tests are P0 requirements.
- **Optional Live Evaluation (Manual / Opt-In)**: Evaluates synthetic Vietnamese golden fixtures against real Gemini API to calibrate confidence thresholds and observe real latency (`p95 < 3s` runtime target, never a hard CI gate). Real user conversations are prohibited in default live evaluation.
- **Real Chrome MV3 Verification**: Unpacked `dist/` verification in real Google Chrome (manifest load, `setAccessLevel`, SW restart, Shadow DOM, `isTrusted`) is marked `NOT_RUN` until executed in an environment with Chrome unpacked loading access.

## 3. Extension Resilience & Privacy-Safe Observability
- **Bounded Budgets**: Gemini `10s`/attempt, `<= 2` total HTTP attempts (`18s` wall-clock cap), `0` retries on `400`/`401`/`403`/`429`/`MAX_TOKENS`; Calendar `8s`/request with single `401` token refresh retry; shared rate limit `10` HTTP attempts / `60s` including retries.
- **Fail-Closed Startup & Recovery**: On SW boot, `TrustedStorageBarrier` enforces `TRUSTED_CONTEXTS` on `chrome.storage.local` (failing closed on rejection), reaps stale `Extracting` entries (`> 30s`), and reconciles `saving` writes only when `AccountBinding` is `verified` and matches `(providerAccountId, calendarId, authEpochId)`—preserving `unknown_external_outcome` whenever external write outcome cannot be proven.
- **Zero Sensitive Logging (`src/domain/logger.ts`)**: Strict allowlist logs only `{ timestampIso, correlationId, stage, source, status, errorCode, latencyMs, attemptCount }` and scrubs credential patterns—never raw chat messages, `sourceSnippet`, API keys, or OAuth tokens.
