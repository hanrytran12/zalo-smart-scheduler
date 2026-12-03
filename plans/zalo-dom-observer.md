# Plan: zalo-dom-observer (Zalo Web DOM Adapter & Shadow DOM Suggestion Card)

## Acceptance Criteria
1. Standalone MV3 content-script bundle (`vite.config.ts`): `npm run build` outputs `dist/content/content-entry.js` as a self-contained classic IIFE script with zero ES `import`/`export` statements so Chrome MV3 `content_scripts` executes without syntax errors.
2. Isolated Zalo DOM Adapter (`src/content/dom-selectors.ts`, `src/content/zalo-dom-adapter.ts`): observes Zalo Web messages via `MutationObserver`, captures stable DOM message IDs (`data-msg-id` / `data-message-id` / `data-id`) when available, maintains a per-chat `SingleChatWindowBuffer`, and triggers `0` suggestions for initial-load and scroll-up historical messages while emitting newly arriving messages with context (AC-04).
3. Chat-switching guard (`src/content/content-controller.ts`): tracks `(chatId, chatSwitchEpoch)` across asynchronous extraction roundtrips, discarding stale extraction results and clearing prior-chat automatic suggestions on chat switch so stale suggestions never render in the newly active chat (AC-07).
4. Shadow DOM floating card (`src/content/suggestion-queue.ts`, `src/content/suggestion-card.ts`, `src/content/content-entry.ts`): renders bottom-right inside Shadow DOM strictly without `innerHTML`/`outerHTML`/`insertAdjacentHTML`, enforces bounded suggestion queue (`<= 5`, `1 / N` navigation), preserves `partialTemporal` fields on incomplete ambiguous drafts, keeps Save `disabled` until all missing fields are completed into a valid `CompleteEventDraft`, checks `event.isTrusted === true` on Save/Dismiss interactions, validates all rendered links via `isAllowedCalendarLinkUrl`, and contains zero `chrome.storage` references (AC-13, AC-19).

## Planned Files
- `vite.config.ts`
- `src/content/dom-selectors.ts`
- `src/content/zalo-dom-adapter.ts`
- `src/content/suggestion-queue.ts`
- `src/content/card-dom.ts`
- `src/content/suggestion-card.ts`
- `src/content/content-controller.ts`
- `src/content/content-entry.ts`
- `tests/zalo-dom-observer-adapter.test.ts`
- `tests/zalo-dom-observer-card.test.ts`
- `tests/zalo-dom-observer-hardening.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, named exports only (except Vite config), and `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings and produces a classic IIFE `dist/content/content-entry.js` containing zero ES `import`/`export` statements.
3. `npm test` (`vitest run`) executes all deterministic offline jsdom and unit tests (`0` failures, `0` skipped), verifying initial-load suppression, scroll-up suppression, stable ID capture, chat-switch stale-suggestion rejection, Shadow DOM zero-`innerHTML` rendering, bounded `<= 5` queue (`1 / N`), `event.isTrusted` enforcement, and disabled Save on incomplete ambiguous drafts.
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
