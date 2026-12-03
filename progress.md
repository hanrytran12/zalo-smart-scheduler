# Progress Log

> Updated by the generator agent at the end of each session.

## Completed Features (8/8 PASS via Independent Evaluator Gate)
- **Feature 01 (`initial-setup`, `36356f2`)**: Strict TS/Vite/React/Zod/Vitest MV3 toolchain & Rev 3 docs (**PASS**, Iter 1, Avg `4.89/5`).
- **Feature 02 (`domain-contracts`, `94260db`)**: 3-schema separation, FSM, canonical UTC base32hex ID, `AccountBinding`, Web Locks (`L1..L7`), and `TRUSTED_CONTEXTS` repo (**PASS**, Iter 3, Avg `4.89/5`, `40/40` tests); pinned `antigravity-harness` & `engines.node` (`7b189c8`).
- **Feature 03 (`local-prefilter`, `606e520`)**: Vietnamese prefilter, always-on redactor across all 3 sources, single-chat sliding window (**PASS**, Iter 5, Avg `4.89/5`, `49/49` tests).
- **Feature 04 (`gemini-extractor`, `14c2344`)**: Structured Gemini extractor, Stage 2 normalization/grounding, `<= 2` attempt budget (**PASS**, Iter 1, Avg `4.89/5`, `56/56` tests).
- **Feature 05 (`calendar-client`, `cd10850`)**: Account-scoped idempotent Calendar client, 409/restart reconciliation, UTC Template URL fallback (**PASS**, Iter 2, Avg `4.89/5`, `68/68` tests).
- **Feature 06 (`zalo-dom-observer`, `416d667`)**: Standalone classic IIFE bundle (`133,522` B in build), Zalo DOM adapter, closed Shadow DOM card (**PASS**, Iter 2, Avg `4.89/5`, `79/79` tests).
- **Feature 07 (`extension-runtime`, `87649cc`)**: Service Worker orchestrator, Chrome profile-ID pinning, React 19 Popup/Options UI, Context Menu fallback, `B1`–`B3` guards (**PASS**, Iter 3, Avg `4.89/5`, `96/96` tests).

## Session 8 - Feature 08 (`e2e-hardening`) Complete (2026-12-04)

**Goal**: Implement cross-module Zalo Web fixture E2E integration tests, hermetic MV3 security audit, 40-case synthetic Vietnamese golden dataset & runner, opt-in synthetic-only CLI/docs, and carried-forward `N1` scoped clear, finishing V1 (`8/8` features).
**What was done**:
- Fixed carried-forward `N1` across `src/content/{suggestion-queue,content-controller,content-entry}.ts` and `src/background/orchestrator.ts` (scoping `CLEAR_SUGGESTIONS` by `chatId` on single-chat opt-out while keeping `context_menu`, `manual_input`, and `saving` items).
- Added `eval/golden-vietnamese-synthetic.json` (`40` cases `syn-01`..`syn-40`), `src/eval/{golden-runner,live-eval-cli}.ts`, `tests/e2e-hardening-{integration,security-audit,golden-eval}.test.ts` (`7` tests total: `OptionsApp`/`PopupApp`, `DEFAULT_ZALO_SELECTORS` `chat-header-title`, scroll-up suppression, OTP redaction, closed Shadow DOM card save, `parseContentPushMessage`, `40/40` golden eval, hermetic Vite temp MV3 audit, subprocess CLI check), `docs/ARCHITECTURE.md` complete module list, and `README.md`.
- Resolved all Iter-1 findings (`B1`, `B2`, `NB1`) and passed independent fresh-context Evaluator on **Iteration 2** (`e2e-hardening-iter-2`, **PASS**, Avg `4.89 / 5.00`, Min `4`, Evidence `5 / SPECIFIC`, `0` blocking, `28` files / `103/103` Vitest PASS, `0` warnings deterministic build) authorized via `npx harness gate`.

**Environment Note (`NOT_RUN` Offline)**:
- Real Google Chrome unpacked `dist/` loading, DevTools inspection, and live Gemini/Google OAuth/Calendar requests remain `NOT_RUN` in this automated offline workspace; see the reproducible manual checklist in `README.md`.
