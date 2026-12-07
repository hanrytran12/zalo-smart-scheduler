# Architecture — zalo-smart-scheduler

> Current MV3 Extension Architecture for `zalo-smart-scheduler`.

## 1. Architectural Posture
- **Runtime**: Pure Chrome Manifest V3 Extension (TypeScript `strict: true`, ESM, React, Vite, Zod, Vitest). Zero backend server and zero Agent Loop / RAG / Multi-Agent frameworks in runtime.
- **Role of Gemini**: Pure stateless **Structured Event Extractor** over HTTPS (`x-goog-api-key`, `responseMimeType: "application/json"`, `responseJsonSchema`).
- **Development Isolation**: Offline tests (`tests/`) and synthetic evaluation tools (`src/eval/`, `eval/`) are excluded from the extension build bundle (`dist/`).

## 2. Manifest Permissions, Host Permissions & Endpoint Allowlist Matrix
- **`permissions`**: `["storage", "identity", "identity.email", "contextMenus"]`. The worker reads only the primary Chrome profile ID and pins Calendar token requests to that account. Email is never consumed or stored.
- **`host_permissions` (Origin-Level Only)**: `https://chat.zalo.me/*`, `https://generativelanguage.googleapis.com/*`, `https://www.googleapis.com/*`, `https://oauth2.googleapis.com/*`. Chrome MV3 **ignores URL paths** when evaluating `host_permissions`; manifest patterns restrict origins only and do not provide path-level isolation.
- **Application-Level Endpoint Allowlists (`src/domain/endpoint-allowlist.ts`)**: Enforces exact HTTPS origin and path rules programmatically: Gemini `/v1beta/models/{model}:generateContent` (zero query keys), Calendar `/calendar/v3/calendars/primary/events` (or `/{base32hexId}`), and OAuth revoke `/revoke` (POST body only).
- **`oauth2`**: Public `client_id` injected via build-time `VITE_GOOGLE_OAUTH_CLIENT_ID` (zero `client_secret`); least-privilege scope `https://www.googleapis.com/auth/calendar.events.owned` (owned calendars including `primary`; excludes shared calendars; `calendars.get` is not authorized by this scope).
- **Stable Extension ID**: Dev builds optionally inject `VITE_EXTENSION_PUBLIC_KEY` into `manifest.json` `"key"`; Chrome Web Store uploads strip `"key"` and use Store-assigned key.
- **CSP (`extension_pages`)**: `script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';`.

## 3. Trust Boundaries, Credential Barrier & Confirmation Authz
- **Fail-Closed Credential Barrier (`src/domain/storage-barrier.ts`)**: SW enforces `chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` through `TrustedStorageBarrier` with privacy-safe error handling. Credential-dependent reads/writes fail closed until initialization succeeds; `chrome.storage.session` remains `TRUSTED_CONTEXTS`. Content Script never reads `chrome.storage.*` and never receives API keys or OAuth tokens over messaging.
- **Authoritative Source Classification**: SW derives `automatic` (`chat.zalo.me` tab) and `context_menu` (native `chrome.contextMenus.onClicked`) from sender context—never trusting a Content Script flag. SW re-verifies consent, chat opt-in, and `local-prefilter` on `automatic`, and runs mandatory redaction across extraction paths.
- **Confirmation Authorization & Direct Calendar Edits**: SW owns the 7-state Suggestion Lifecycle (`Detected`, `Extracting`, `Suggested`, `Saving`, `Saved`, `Dismissed`, `Failed`), binds `suggestionId` to `(origin, tabId, chatId, draftRevision, state)`, rejects replays/stale revisions/cross-tab writes, and routes user-confirmed Calendar create (`POST`), update (`PATCH`), and delete (`DELETE`) operations through `src/background/orchestrator-calendar-ops.ts` and `src/calendar/calendar-mutations.ts`. UI checks `event.isTrusted === true` inside a closed Shadow DOM with zero `innerHTML`.

## 4. 3-Schema Extraction Pipeline (`src/domain/schemas.ts`)
`ExtractionOutputSchema` (raw wire JSON + `finishReason`) -> Normalization & default duration -> `EventDraftSchema` (preserves `partialTemporal` and `missingFields` on `ambiguous`) -> Semantic & heuristic source grounding check -> User review (Save disabled while incomplete) -> `CompleteEventDraftSchema` before Calendar write.

## 5. Account-Scoped Calendar Idempotency, Safe Cancellation & Concurrency
- **AccountBinding (`src/domain/account-binding.ts`)**: Explicitly distinguishes `verified` vs. `unverified` account/calendar identity, separated from `authEpochId`. Fails closed when account identity cannot be verified and rejects stale `connect` results via atomic `(authOpSeq, wipeGeneration, session)` checks. Missing profile ID or authorization keeps the Template URL fallback available.
- **Deterministic ID (`src/domain/event-id.ts`)**: Normalizes `startISO`/`endISO` to canonical UTC instants before hashing into lowercase base32hex (`[a-v0-9]`, 52 chars).
- **Safe Cancellation vs. External Side Effects**: `wipeGeneration` stops stale local storage writes after revocation/wipe/credentials deletion, while preserving `unknown_external_outcome` on pending external writes.
- **Concurrency & Retention**: Ordered Web Locks (`L1..L7`, zero outbound `fetch()` inside locks); `zss_msg_dedupe_v1` (7d TTL) and `zss_event_writes_v1` (30d terminal retention, active `saving`/`unknown_external_outcome` never evicted).

## 6. Module Layout (`src/`, `< 200` lines/file, pure LF, named exports)
- `src/manifest-config.ts`: Least-privilege MV3 manifest builder.
- `src/domain/`: `temporal.ts`, `semantic-lifecycle.ts`, `schemas.ts`, `draft-normalizer.ts`, `endpoint-allowlist.ts`, `account-binding.ts`, `conversation-identity.ts`, `event-id.ts`, `event-match.ts`, `lifecycle.ts`, `messages.ts`, `retention.ts`, `storage-adapter.ts`, `storage-barrier.ts`, `storage-locks.ts`, `storage-schemas.ts`, `storage-wipe.ts`, `storage-repo.ts`, `logger.ts`.
- `src/prefilter/`: `text-normalize.ts`, `redactor-patterns.ts`, `redactor.ts`, `intent-filter.ts`, `event-state-memory.ts`, `adaptive-context.ts`, `window-buffer-ops.ts`, `context-window.ts`, `pipeline.ts`.
- `src/llm/`: `extractor-port.ts`, `prompt-builder.ts`, `grounding.ts`, `response-validator.ts`, `gemini-http.ts`, `gemini-extractor.ts`.
- `src/calendar/`: `template-url.ts`, `oauth-client.ts`, `account-resolver.ts`, `event-matcher.ts`, `calendar-http.ts`, `calendar-create.ts`, `calendar-mutations.ts`, `write-ledger.ts`, `mutation-reconciler.ts`, `reconciler.ts`, `calendar-client.ts`.
- `src/content/`: `conversation-resolver.ts`, `dom-selectors.ts`, `dom-message-tracker.ts`, `zalo-dom-adapter.ts`, `suggestion-queue.ts`, `card-edit-state.ts`, `card-candidate-dom.ts`, `card-dom.ts`, `suggestion-card.ts`, `content-trigger-sync.ts`, `content-controller.ts`, `content-entry.ts`.
- `src/background/`: `sender-guard.ts`, `scoped-wipe.ts`, `runtime-store.ts`, `event-match-signals.ts`, `event-candidate-resolver.ts`, `extraction-consolidator.ts`, `extraction-handler.ts`, `orchestrator-calendar-ops.ts`, `orchestrator.ts`, `service-worker.ts`.
- `src/ui/`: `shared/{Icons.tsx,runtime-bridge.ts,ui-theme.css}`, `popup/{index.html,main.tsx,popup.css,PopupApp.tsx}`, `options/{index.html,main.tsx,options.css,OptionsApp.tsx}`.
- `src/eval/`: `eval-schema.ts`, `calibration.ts`, `eval-metrics.ts`, `eval-grader.ts`, `golden-runner.ts`, `live-eval-cli.ts` (`eval/golden-vietnamese-synthetic.json`, `eval/benchmark-vietnamese-synthetic.json`).
