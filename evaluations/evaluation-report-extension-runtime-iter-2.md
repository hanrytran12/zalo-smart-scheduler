# Independent evaluation of extension-runtime, iteration 2

**FAIL**. The packaged worker cannot establish a verified Calendar connection. Two deletion scenarios also leave incorrect local state after the operation returns.

Evaluated at 2026-12-03T21:10:45.769Z. Run `run-20261203200728-9116f2f4`, iteration `extension-runtime-iter-2`. The 194-file snapshot `sha256:ac8cfcebfa732fbea3d5a8dd607b58b46e795ecb76d6b0acaae01765abf19015` and Git HEAD `416d667450c0d2c59d05c3b4e759f1de4749a1d7` matched the handoff and request. The [evaluation record](evaluation-record-extension-runtime-iter-2.json) binds the same revision.

## Independent verification

| Command | Exit | Result |
| --- | --- | --- |
| `git rev-parse HEAD` | 0 | 416d667450c0d2c59d05c3b4e759f1de4749a1d7 |
| `npx harness snapshot --json` | 0 | sha256:ac8cfcebfa732fbea3d5a8dd607b58b46e795ecb76d6b0acaae01765abf19015, 194 files, matching HEAD. |
| `npx harness scope-check --json` | 0 | inScope=true, 27 checked paths, violations=[] |
| `npx harness verify --json` | 0 | valid=true, issues=[], awaiting_review |
| `npm run check` | 0 | tsc --noEmit, zero errors |
| `npm run build` | 0 | 157 modules, 0 warnings, 79.03 kB service worker and 133522-byte classic content entry |
| `npm test` | 0 | 24 files, 93 passed |
| `bash init.sh` | 0 | 27 passed, 0 failed, 1 optional lint skip |
| `bash tools/audit-harness.sh .` | 0 | 35 passed, 0 failed |
| `bash tools/ci-verify.sh --static .` | 0 | 12 passed, 0 failed |
| `bash tools/ci-verify.sh --state .` | 0 | 2 passed, 0 failed |
| `npx harness bootstrap --verify-only --json` | 0 | 27 passed, 0 failed, 1 optional lint skip |

A separate Node scan of 104 source, test, script and document files found zero CR bytes and zero files at or above 200 lines. The source import graph had no cycles. An explicit-any/default-export scan of TypeScript source and tests found no matches. Git lists all three shell scripts as 100755. The request lists all 14 runtime case names verbatim. There is no separate test:e2e script for this feature. Browser loading and live provider calls remain unverified.

The three iteration-1 regression cases in `tests/extension-runtime-regressions.test.ts` pass. Full-tab Options can request status, test the Gemini connection, and grant consent. On boot, stale extractions transition to Failed/SW_RESTARTED while fresh records survive. Concurrent duplicate detections coalesce, all Gemini attempts count toward the rate limit, and an opted-out automatic extraction is discarded while a manual extraction can finish. The security, flows, lifecycle and UI suites cover authorization, redaction, native-context selection handling, manual draft recovery, and fallback links. The direct Calendar success cases in those suites construct a client with a test-only account identity probe.

## Blocking issues

- B1. src/background/service-worker.ts:94 constructs the shipped Calendar client without an AccountIdentityProbe. src/calendar/account-resolver.ts:85 can only return verified from that port. Even a successful primary-calendar list and a valid OAuth token always leave Connect unverified. No new installation can directly save a Calendar event. Wire a trustworthy production identity path within the approved permission boundary and test the shipped composition. Ambiguous accounts must retain the fallback.
- B2. src/background/orchestrator.ts:117 starts AUTH_CONNECT independently of reset and disconnect. src/calendar/calendar-client.ts:70 persists its binding after provider I/O without checking whether wipeGeneration or the current auth operation changed. An older connect overwrote the disconnected epoch after a completed factory reset. Guard auth-result persistence and stale responses against a later wipe or disconnect.
- B3. src/background/scoped-wipe.ts:87 clears credentials and returns an empty unknownOutcomeWriteIds even for a persisted saving event. The subsequent disconnect at src/background/orchestrator.ts:160 changes that entry to abandoned_account_switch. Preserve pending external outcomes under the wipe locks, and surface the affected IDs. The existing lifecycle test exercises history first, hiding this distinct credentials-only failure.

## Offline checks on the shipped worker

The independent Node process imported `dist/background/service-worker.js` in a fresh process, registered its real message listener against in-memory Chrome storage, and replaced provider HTTP with deterministic fixtures. All requests went through that listener with a trusted Popup sender. No browser or external account was used.

1. **Calendar connection.** Supplied a successful identity token result and a 200 primary events list with `accessRole=owner` and one existing item. After one GET, AUTH_CONNECT returned `connected=false`, `binding.status=unverified`, `reason=scope_insufficient`. The production constructor omits the only port that can produce `verified`. Empty calendars, denied tokens, and nonempty calendars without trustworthy identity should continue to fail closed.
2. **Reset during connection.** Held the successful events-list response, completed a factory reset, and then released the earlier response. Immediately after reset the stored epoch was `epoch_1796332190338_4` with reason `disconnected`. After the old connect finished the epoch reverted to `epoch_1796332190338_3` with reason `scope_insufficient`. The generation and auth operation must be checked in the same transaction that persists a connection result.
3. **Credential deletion during an unconfirmed write.** Seeded one valid ledger entry `abcde` in `saving`, then invoked credentials deletion directly. The operation returned `newWipeGeneration=1` and `unknownOutcomeWriteIds=[]`. The persisted entry became `abandoned_account_switch` and lost its protection against terminal retention. A Calendar request already accepted by the provider can still finish.
4. **Single-chat opt-out.** With two synthetic Zalo tabs (IDs 1 and 2), opting out of chat A sent an unqualified `CLEAR_SUGGESTIONS` to both tabs. The content controller's handler clears all cards. The scoped worker-side pruning correctly preserves unrelated-origin records. See N1.

## Non-blocking note

N1. src/background/orchestrator.ts:136 broadcasts CLEAR_SUGGESTIONS to every Zalo tab when a single chat is disabled. src/content/content-controller.ts:115 clears the entire UI queue, including unrelated chats and explicit context-menu cards still retained by the service worker. Scope this UI invalidation to the affected automatic suggestions.

## Rubric

| Dimension | Score |
| --- | --- |
| buildCompile | 5/5 |
| harnessCompleteness | 5/5 |
| documentationQuality | 4/5 |
| stateManagement | 2/5 |
| verificationMechanisms | 3/5 |
| scopeControl | 5/5 |
| sessionLifecycle | 5/5 |
| makerCheckerLoop | 5/5 |
| evidenceQuality | 4/5 |

Average 4.22/5. Minimum 2/5. Specific evidence 4/5. Three blocking issues and zero automatic-fail triggers. The Maker may use the remaining iteration to fix the production integration, protect connection ordering, and retain ambiguous write outcomes.
