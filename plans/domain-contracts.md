# Plan: domain-contracts (Shared Schemas, Messaging, Lifecycle FSM, AccountBinding & Storage Repo)

## Acceptance Criteria
1. `ExtractionOutputSchema`, `EventDraftSchema`, and `CompleteEventDraftSchema` enforce strict `.strict()` validation, reject unknown fields/invalid calendar dates/end-before-start, normalize `found` drafts with configurable default duration when `endISO` is `null`, and preserve `partialTemporal` + `missingFields` on incomplete `ambiguous` drafts.
2. Strict discriminated-union MV3 message contracts (`src/domain/messages.ts`) enforce runtime validation and prevent raw credentials or arbitrary Content Script source flags from crossing message boundaries.
3. Application-level endpoint allowlists (`src/domain/endpoint-allowlist.ts`) enforce exact HTTPS scheme, approved origins, and exact Gemini/Calendar/OAuth-revoke paths while `docs/ARCHITECTURE.md` and `src/manifest-config.ts` honestly reflect Chrome MV3 origin-only `host_permissions` semantics (plus tightened Base64 mod-4 and OAuth Client ID prefix validation).
4. Seven-state Suggestion Lifecycle FSM (`src/domain/lifecycle.ts`) enforces explicit legal transitions, separates extraction vs. Calendar write failure metadata (including `unknown_external_outcome`), rejects illegal transitions and terminal replays, validates `ConfirmationBinding`, and persists zero raw chat conversation bodies.
5. `AccountBinding` (`src/domain/account-binding.ts`) separates `verified` vs. `unverified` account/calendar identity from `authEpochId`, fails closed on unverified or mismatched accounts, and `src/domain/event-id.ts` generates repeatable canonical-UTC lowercase base32hex Calendar Event IDs matching `/^[a-v0-9]{5,1024}$/`.
6. `TrustedStorageBarrier` (`src/domain/storage-barrier.ts`) enforces fail-closed `TRUSTED_CONTEXTS` initialization with privacy-safe error handling, deduplicated concurrent init, retry, and SW-restart safety (wired into `src/background/service-worker.ts`).
7. `OrderedLockCoordinator` (`src/domain/storage-locks.ts`), versioned storage schemas (`src/domain/storage-schemas.ts`), `DomainStorageRepository` (`src/domain/storage-repo.ts`), and `createPrivacySafeLogger` (`src/domain/logger.ts`) enforce deadlock-free lock ordering (`L1..L7`), concurrent RMW safety, retention/bounded storage, `wipeGeneration` mismatch handling with explicit external-side-effect caveats, and zero credentials or raw chat text in diagnostic logs.

## Planned Files
- `docs/ARCHITECTURE.md`
- `docs/RELIABILITY.md`
- `quality-document.md`
- `src/manifest-config.ts`
- `src/background/service-worker.ts`
- `src/domain/temporal.ts`
- `src/domain/schemas.ts`
- `src/domain/draft-normalizer.ts`
- `src/domain/endpoint-allowlist.ts`
- `src/domain/account-binding.ts`
- `src/domain/event-id.ts`
- `src/domain/lifecycle.ts`
- `src/domain/messages.ts`
- `src/domain/storage-locks.ts`
- `src/domain/storage-barrier.ts`
- `src/domain/storage-adapter.ts`
- `src/domain/storage-schemas.ts`
- `src/domain/retention.ts`
- `src/domain/storage-wipe.ts`
- `src/domain/storage-repo.ts`
- `src/domain/logger.ts`
- `tests/initial-setup.test.ts`
- `tests/domain-schemas-and-temporal.test.ts`
- `tests/domain-lifecycle-and-messages.test.ts`
- `tests/domain-messages.test.ts`
- `tests/domain-account-and-event-id.test.ts`
- `tests/domain-storage-and-locks.test.ts`
- `tests/domain-retention-and-wipe.test.ts`
- `tests/domain-endpoints-and-logger.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings and standalone `dist/content/content-entry.js`.
3. `npm test` (`vitest run`) executes all 8 deterministic offline test files with `0` failures and `0` skipped tests.
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` all exit `0`.
5. Every created/modified source, test, and doc file is strictly `< 200` lines with pure LF (`0` CR bytes).
