# Plan: extension-runtime (Service Worker Orchestrator, Context Menu & Popup/Options UI)

## Acceptance Criteria
1. Service Worker sender guard & orchestrator (`src/background/sender-guard.ts`, `src/background/runtime-store.ts`, `src/background/extraction-handler.ts`, `src/background/orchestrator.ts`, `src/background/service-worker.ts`):
   - Authoritatively classifies every `chrome.runtime.onMessage` sender (`extension_page` vs. top-frame `https://chat.zalo.me` `zalo_content`), rejecting spoofed source flags, unauthorized opt-in bypasses, and Content Script credential/control requests fail-closed (`UNAUTHORIZED_SENDER`).
   - Enforces explicit consent (`CONSENT_REQUIRED`, Automatic Detection OFF by default), SW-side per-chat opt-in (`CHAT_NOT_OPTED_IN`), SW-side prefilter + mandatory redaction re-check across all 3 paths (`automatic`, `context_menu`, `manual_input`), centralized multi-tab deduplication (1 Gemini call across tabs), shared all-attempt rate limiter (`10` attempts / `60s` including retries), and `wipeGeneration` + `AbortController` invalidation on consent revocation/data wipe.
   - Authorizes every Calendar write via `assertConfirmationAuthorized()` (`suggestionId`, `draftRevision`, `origin`, `tabId`, `chatId`, plus defense-in-depth rejection of `manual_input` with non-null `tabId`), awaits boot `reconcilePendingWrites()`, and registers Context Menu `"zss-extract-selection"` fallback scoped to `https://chat.zalo.me/*`.
2. React 19 Popup & Options UI (`src/ui/shared/runtime-bridge.ts`, `src/ui/popup/ManualInputPanel.tsx`, `src/ui/popup/PopupApp.tsx`, `src/ui/popup/main.tsx`, `src/ui/options/OptionsApp.tsx`, `src/ui/options/main.tsx`):
   - Popup renders Consent Gate with Paid vs. Unpaid Gemini API Terms & Privacy disclosure, Per-Chat Opt-In toggle (blocked until consent granted), Google Connect/Disconnect, Manual Input failsafe with `zss_manual_draft_v1` session draft recovery and UTC Template URL fallback rendering, and scoped Data Wipe actions (`history`, `watched_chats`, `credentials`, `factory_reset`).
   - Options renders BYOK Gemini API key save/clear (never exposing raw key in runtime messages), model and `defaultDurationMinutes` settings, Gemini connection test, Privacy Policy / Unpaid vs. Paid disclosure, and consent revocation.

## Iteration 3

Use the approved identity.email permission for the stable primary profile ID only. Bind Calendar token acquisition and refresh to that ID. Reject stale connection commits after auth rotation or wipe. Preserve ambiguous writes on credential deletion. Verify worker composition with synthetic Chrome and Calendar responses.

## Planned Files
- `src/calendar/write-ledger.ts`
- `src/calendar/calendar-client.ts`
- `tests/extension-runtime-auth-wipe.test.ts`
- `src/manifest-config.ts`
- `src/calendar/oauth-client.ts`
- `src/calendar/reconciler.ts`
- `docs/ARCHITECTURE.md`
- `tests/initial-setup.test.ts`
- `src/background/sender-guard.ts`
- `src/background/scoped-wipe.ts`
- `src/background/runtime-store.ts`
- `src/background/extraction-handler.ts`
- `src/background/orchestrator.ts`
- `src/background/service-worker.ts`
- `src/content/content-entry.ts`
- `src/ui/shared/runtime-bridge.ts`
- `src/ui/popup/ManualInputPanel.tsx`
- `src/ui/popup/PopupApp.tsx`
- `src/ui/popup/main.tsx`
- `src/ui/options/OptionsApp.tsx`
- `src/ui/options/main.tsx`
- `tests/extension-runtime-security.test.ts`
- `tests/extension-runtime-flows.test.ts`
- `tests/extension-runtime-lifecycle.test.ts`
- `tests/extension-runtime-regressions.test.ts`
- `tests/extension-runtime-ui.test.ts`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with strict TS, `0` `any`, named exports only, and `0` circular imports.
2. `npm run build` (`vite build`) exits `0` with `0` warnings, producing valid MV3 Service Worker, classic IIFE content script, Popup, and Options bundles.
3. `npm test` (`vitest run`) executes all deterministic offline tests (`0` failures, `0` skipped) covering sender authz, consent/opt-in enforcement, multi-tab dedupe, all-attempt rate limiting, confirmation authz, wipe concurrency, Context Menu fallback, Popup Manual Input + draft recovery, scoped data wipe, and Options BYOK/disclosure UI.
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
