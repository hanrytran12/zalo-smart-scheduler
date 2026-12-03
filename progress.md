# Progress Log

> Updated by the generator agent at the end of each session.

## Completed Features (7/8 PASS via Independent Evaluator Gate)
- **Feature 01 (`initial-setup`, `36356f2`)**: Strict TS/Vite/React/Zod/Vitest MV3 toolchain & Rev 3 docs (**PASS**, Iter 1, Avg `4.89/5`).
- **Feature 02 (`domain-contracts`, `94260db`)**: 3-schema separation, FSM, canonical UTC base32hex ID, `AccountBinding`, Web Locks (`L1..L7`), and `TRUSTED_CONTEXTS` repo (**PASS**, Iter 3, Avg `4.89/5`, `40/40` tests); pinned `antigravity-harness` & `engines.node` (`7b189c8`).
- **Feature 03 (`local-prefilter`, `606e520`)**: Vietnamese prefilter, always-on redactor across all 3 sources, single-chat sliding window (**PASS**, Iter 5, Avg `4.89/5`, `49/49` tests).
- **Feature 04 (`gemini-extractor`, `14c2344`)**: Structured Gemini extractor, Stage 2 normalization/grounding, `<= 2` attempt budget (**PASS**, Iter 1, Avg `4.89/5`, `56/56` tests).
- **Feature 05 (`calendar-client`, `cd10850`)**: Account-scoped idempotent Calendar client, 409/restart reconciliation, UTC Template URL fallback (**PASS**, Iter 2, Avg `4.89/5`, `68/68` tests).
- **Feature 06 (`zalo-dom-observer`, `416d667`)**: Standalone classic IIFE bundle (`133,522` B in build), Zalo DOM adapter, closed Shadow DOM card (**PASS**, Iter 2, Avg `4.89/5`, `79/79` tests).

## Session 7 - Feature 07 (`extension-runtime`) Complete (2026-12-04)

**Goal**: Implement MV3 Service Worker orchestrator, Google profile-ID pinning, Context Menu fallback, and React 19 Popup/Options UI, resolving all Iter-1 & Iter-2 Evaluator findings.
**What was done**:
- Added `src/background/{sender-guard,scoped-wipe,runtime-store,extraction-handler,orchestrator}.ts`, updated `service-worker.ts`, `content-entry.ts`, `manifest-config.ts` (`identity.email` for opaque profile `.id` only), `calendar/{oauth-client,reconciler,write-ledger,calendar-client}.ts`, and `src/ui/{shared/runtime-bridge.ts,popup/*,options/*}`.
- Resolved all Iter-1 & Iter-2 blockers (`B1`–`B3`): full-tab Options sender guard, SW-boot `> 30s` stale `Extracting` reaping, mid-flight opt-out/wipe abort, production `chrome.identity` primary profile ID pinning (without reading/storing/logging email) + `401` refresh + restart reconciliation + Template URL fallback, atomic `ConnectPrecondition`/`authOpSeq`/`wipeGeneration` transaction guards, and `unknown_external_outcome` preservation on direct `credentials` wipe (`96/96` Vitest PASS across `25` files, `0` warnings build).
- Passed independent fresh-context Evaluator on **Iteration 3** (`extension-runtime-iter-3`, **PASS**, Avg `4.89 / 5.00`, Min `4`, Evidence `5 / SPECIFIC`, `0` blocking) authorized via `npx harness gate`.

**Follow-ups carried forward to Feature 08 (`e2e-hardening`)**:
- `N1`: Scope `CLEAR_SUGGESTIONS` on single-chat opt-out (`TOGGLE_CHAT_OPT_IN(enabled: false)`) in `src/content/content-controller.ts` + `orchestrator.ts`.
- `N2`: Offline synthetic E2E fixture suite, MV3 security audit, 30–50 case synthetic Vietnamese golden eval, and real Chrome MV3 unpacked manual verification checklist (`NOT_RUN` offline).

**Next session**: Proceed directly to Feature 08 (`e2e-hardening`).
