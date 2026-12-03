# Plan: local-prefilter (Vietnamese Pre-Filter, Mandatory Redactor & Context Window)

## Acceptance Criteria
1. Deterministic Vietnamese schedule-intent pre-filter (`src/prefilter/intent-filter.ts`) handles diacritic and ASCII Vietnamese, returns `shouldExtract: false` (0 LLM calls) for irrelevant casual chats, prices/quantities, and bare past statements, and returns `shouldExtract: true` for relative dates/times, ambiguous date+action phrases, and multi-message rescheduling cues.
2. Always-on mandatory sensitive redactor (`src/prefilter/redactor.ts`) masks OTP codes, explicit passwords/credentials/tokens (`AIza`, `ya29.`, `sk-`, `ghp_`, `Bearer`, JWT, `mk`/`pass`/`mật khẩu`), and 9-19 digit account/card numbers across all 3 sources (`automatic`, `context_menu`, `manual_input`) with zero disable switch, while preserving valid dates and ISO timestamps.
3. Single-chat context window (`src/prefilter/context-window.ts`) enforces `<= 5` messages and `<= 1,500` combined characters strictly within a single `chatId`, rejects cross-chat mixing fail-closed, isolates per-chat ring buffers, and supports stable DOM message IDs with minute-bucket fallback via `buildMessageFingerprint`.
4. Unified prefilter preparation pipeline (`src/prefilter/pipeline.ts`) enforces mandatory redaction on all 3 sources, applies single-chat windowing + intent filtering on `automatic`, and bypasses intent filtering (without bypassing redaction) on `context_menu` and `manual_input`.

## Planned Files
- `src/prefilter/text-normalize.ts`
- `src/prefilter/redactor-patterns.ts`
- `src/prefilter/redactor.ts`
- `src/prefilter/intent-filter.ts`
- `src/prefilter/context-window.ts`
- `src/prefilter/pipeline.ts`
- `tests/local-prefilter-intent.test.ts`
- `tests/local-prefilter-redactor.test.ts`
- `tests/local-prefilter-window-and-pipeline.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, named exports only, and `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings.
3. `npm test` (`vitest run`) executes all existing + new deterministic offline tests with `0` failures and `0` skipped tests.
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
