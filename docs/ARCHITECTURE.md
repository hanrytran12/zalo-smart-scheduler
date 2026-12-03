# Architecture — zalo-smart-scheduler (V1)

> Approved V1 MV3 Extension Architecture (Rev 3) for `zalo-smart-scheduler`.

## 1. Architectural Posture
- **Runtime**: Pure Chrome Manifest V3 Extension (TypeScript `strict: true`, ESM, React, Vite, Zod, Vitest). Zero backend server and zero Agent Loop / RAG / Multi-Agent frameworks in runtime.
- **Role of Gemini**: Pure stateless **Structured Event Extractor** over HTTPS (`x-goog-api-key`, `responseMimeType: "application/json"`, `responseJsonSchema`).
- **Governance Separation**: Antigravity Harness V2 (`AGENTS.md`, `.harness/`, `evaluations/`, `plans/`, `tools/`) governs development only and is isolated from extension bundle `dist/`.

## 2. Manifest Permissions, Host Permissions & CSP Matrix
- **`permissions`**: `["storage", "identity", "contextMenus"]` (zero `tabs`, `scripting`, `identity.email`, `unlimitedStorage`).
- **`host_permissions`**: `https://chat.zalo.me/*`, `https://generativelanguage.googleapis.com/v1beta/*`, `https://www.googleapis.com/calendar/v3/*`, `https://oauth2.googleapis.com/revoke` (path-narrowed; `/revoke` lacks CORS headers so SW host permission is required).
- **`oauth2`**: Public `client_id` injected via build-time `VITE_GOOGLE_OAUTH_CLIENT_ID` (zero `client_secret`); least-privilege scope `https://www.googleapis.com/auth/calendar.events.owned` (owned calendars including `primary`; excludes shared calendars; note `calendars.get` is not authorized by this scope).
- **Stable Extension ID**: Dev builds optionally inject `VITE_EXTENSION_PUBLIC_KEY` into `manifest.json` `"key"`; Chrome Web Store uploads strip `"key"` and use Store-assigned key.
- **CSP (`extension_pages`)**: `script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';`.

## 3. Trust Boundaries & Credential Isolation (`P0-01`, `P0-04`, `P0-10`)
- **Storage Isolation**: SW enforces `chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` on `onInstalled`, `onStartup`, and boot; `chrome.storage.session` stays `TRUSTED_CONTEXTS`. Content Script never reads `chrome.storage.*` and never receives API keys or OAuth tokens over messaging. Note: `chrome.storage.local` is not an encrypted OS vault; `TRUSTED_CONTEXTS` isolates credentials from web pages and Content Scripts only.
- **Authoritative Source Classification**: SW derives `automatic` (from `chat.zalo.me` tab), `context_menu` (native `chrome.contextMenus.onClicked`), and `manual_input` (`!sender.tab` + `popup.html`) from sender context—never trusting a Content Script flag. SW re-verifies consent, chat opt-in, and `local-prefilter` on `automatic`, and runs mandatory redaction on all 3 sources.
- **Confirmation Authorization**: SW owns the 7-state Suggestion Lifecycle (`Detected`, `Extracting`, `Suggested`, `Saving`, `Saved`, `Dismissed`, `Failed`), binds `suggestionId` to `(origin, tabId, chatId, draftRevision, state)`, rejects replays/stale revisions/cross-tab writes, and UI verifies `event.isTrusted === true` (residual Content Script trust risk documented honestly; mitigated with Shadow DOM and zero `innerHTML`).

## 4. 3-Schema Extraction Pipeline (`P0-06`, `P0-07`, `P0-11`)
`ExtractionOutputSchema` (raw wire JSON + `finishReason` check) -> Normalization & default duration -> `EventDraftSchema` (preserves `partialTemporal` and `missingFields` on `ambiguous`) -> Semantic & heuristic source grounding check (not a factual correctness guarantee) -> User review (Save disabled while incomplete) -> `CompleteEventDraftSchema` before Calendar write.

## 5. Account-Scoped Calendar Idempotency & Concurrency (`P0-02`, `P0-05`, `P0-09`)
- **Separate Stores**: `zss_msg_dedupe_v1` (7d TTL, max 500 FIFO) vs. `zss_event_writes_v1` (30d retention for terminal entries, max 500 FIFO, active `saving` never evicted).
- **Account Binding**: Bind writes to `(accountCalendarKey, "primary", authEpochId)` derived via `events.list` (`maxResults=1`, minimal fields) without widening OAuth scope; halt old-account reconciliation on disconnect or account switch.
- **Deterministic ID**: Normalize `startISO`/`endISO` to canonical UTC instants before hashing into lowercase base32hex (`[a-v0-9]`, 52 chars). Persist `saving` before `POST /events`; verify HTTP `409` / lost-response / SW restart via `GET /events/{id}`.
- **Concurrency & Lock Ordering**: Serialize storage RMW with `navigator.locks` in strict order `L1:auth -> L2:consent_settings -> L3:inflight -> L4:rate_limit -> L5:suggestions -> L6:event_writes -> L7:msg_dedupe` (never hold locks across network `fetch()`); shared rate limiter (`10/60s`) counts every HTTP attempt including retries; `wipeGeneration` prevents stale in-flight results from overwriting wiped storage.

## 6. Module Layout (`src/`, every file `< 200` lines, pure LF, named exports)
- `src/manifest-config.ts`: Least-privilege MV3 manifest builder.
- `src/domain/`, `src/prefilter/`, `src/llm/`, `src/calendar/`, `src/content/`, `src/background/`, `src/ui/` (`popup/`, `options/`).
