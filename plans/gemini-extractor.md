# Plan: gemini-extractor (Gemini Structured Output Extractor & Validation Pipeline)

## Acceptance Criteria
1. Provider-agnostic `LlmExtractor` port (`src/llm/extractor-port.ts`) and `GeminiExtractor` (`src/llm/gemini-extractor.ts`, `src/llm/gemini-http.ts`) call Gemini REST over HTTPS via `assertAllowedGeminiEndpoint` (`x-goog-api-key` header only, zero query keys, `responseMimeType: "application/json"`, `responseJsonSchema`, strict XML `<untrusted_chat_messages>` escaping).
2. Relative Vietnamese date/time and multi-message rescheduling payloads normalize cleanly through `ExtractionOutputSchema` -> `normalizeExtractionToDraft` -> `EventDraftSchema`, applying configurable `defaultDurationMinutes` when `found` `endISO` is `null` (AC-01, AC-03).
3. Ambiguous responses preserve known `partialTemporal` fields (`knownDateISO`, `knownTime24h`, `meridiemHint`) and `missingFields` without forcing guessed timestamps (AC-13).
4. Stage 2 validation (`src/llm/response-validator.ts`) checks `finishReason` before JSON parsing, enforces temporal year/duration bounds and heuristic `sourceSnippet` grounding (overlap `>= 0.7`, flagging `UNGROUNDED_OUTPUT` while documenting it is a heuristic friction check, not a factual correctness guarantee), caps total HTTP attempts at `<= 2` (non-additive across transient and repair retries, wall-clock `<= 18s`, attempt timeout `<= 10s`), counts every attempt including retries through the injected rate limiter, and performs `0` retries on `400`/`401`/`403`/`429`/`MAX_TOKENS`/`SAFETY`/caller abort (AC-14).

## Planned Files
- `src/llm/extractor-port.ts`
- `src/llm/prompt-builder.ts`
- `src/llm/grounding.ts`
- `src/llm/response-validator.ts`
- `src/llm/gemini-http.ts`
- `src/llm/gemini-extractor.ts`
- `tests/gemini-extractor-validation.test.ts`
- `tests/gemini-extractor-client.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, named exports only, and `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings.
3. `npm test` (`vitest run`) executes all deterministic offline tests with mock HTTP transport (`0` live API calls, `0` failures, `0` skipped).
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
