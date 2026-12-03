---
name: browser-extension-development
description: "Build Manifest V3 browser extensions: manifest.json, minimal permissions, content scripts, DOM observation, typed messaging, ephemeral service workers, chrome.storage, CSP, and testing. Use for MV3 coding. Don't use for MV3 security audits (browser-extension-security) or general web apps (react)."
---

# Browser Extension Development (Manifest V3)

> Primary Type: `KNOWLEDGE` | Bundle: `browser-extension` | License: `Apache-2.0` (Original research-driven AntiKit skill; preserves consolidated `content-script`, `dom-observation`, `browser-messaging`, and `browser-service-worker` capabilities as explicit on-demand references per Gate A Decisions A3/A4).
> Grounded Standards (2026-12-03): [Chrome Extensions MV3 Overview](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3), [Content Scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts), [Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/messaging), [Service Worker Lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle), [Declare Permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions), [Chrome Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage), and [MDN MutationObserver](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver).

## 1. Scope & Activation Boundaries
- **Owns**: End-to-end Manifest V3 browser extension architecture and implementation across Chromium/WebExtensions — `manifest.json` structure, permissions minimization, isolated content scripts & Shadow DOM UI, safe dynamic DOM observation, typed cross-context messaging, ephemeral service worker lifecycles, `chrome.storage` persistence, MV3 CSP compliance, untrusted host-page handling, resilient error recovery, and extension testing/debugging.
- **Composes with**: `browser-extension-security` (read-only MV3 security & store privacy audits), `typescript` (strict message/storage typing), `react` (popup/side-panel/options UI), and `unit-testing` / `integration-testing` (pure logic fakes + browser harness testing).
- **Out of Scope**: Read-only security/privacy auditing (`browser-extension-security`), general web-app React/SPA development (`react`), or backend server API design (`rest-api-design`). Never hardcode site-specific DOM selectors into reusable architecture patterns — isolate host-page adapters cleanly behind configurable interfaces.
- **On-Demand References (Read Only When Trigger Matches)**:
  - Read [references/content-scripts-and-dom.md](references/content-scripts-and-dom.md) **only** when injecting content scripts, building Shadow DOM UI, or observing dynamic webpage DOM mutations (`MutationObserver` / SPA navigation).
  - Read [references/messaging-and-storage.md](references/messaging-and-storage.md) **only** when designing cross-context message contracts (`sendMessage` / `Port`), validating senders, or structuring `chrome.storage` persistence/sync.
  - Read [references/service-worker-lifecycle.md](references/service-worker-lifecycle.md) **only** when implementing background service worker event listeners, `chrome.alarms` scheduling, state rehydration, or `chrome.offscreen` documents.

## 2. Manifest V3 Core Invariants
1. **Least-Privilege Manifest & Permissions**:
   - Declare `manifest_version: 3` and request only the minimum `permissions` and narrow `host_permissions` actually needed.
   - Prefer `activeTab` + programmatic `chrome.scripting.executeScript` or `optional_permissions` / `optional_host_permissions` requested on explicit user gesture over broad static `<all_urls>` grants.
   - Restrict `web_accessible_resources` strictly to the specific asset paths and host `matches` that genuinely need them.
2. **Ephemeral Service Worker Discipline**:
   - MV3 background service workers terminate after short idle periods (`~30s`) and have **no DOM / `window` / `localStorage`**.
   - Register all `chrome.*` event listeners synchronously at top-level module evaluation, persist state in `chrome.storage.session` or `chrome.storage.local` (never global RAM variables), and schedule recurring/delayed tasks with `chrome.alarms` (never `setTimeout`/`setInterval` across wakeups).
3. **Treat Host Webpage DOM & Page Scripts as Untrusted**:
   - Content scripts share the DOM tree with arbitrary website code (isolated JS world, shared DOM). Always sanitize/escape page-derived text (`textContent` / DOM builders, never `innerHTML`) and validate every `window.postMessage` payload against strict schemas and origin checks.
   - Isolate target-site DOM selectors behind a thin site-adapter module with defensive null checks and graceful degradation when host markup changes.
4. **MV3 CSP & Zero Remote-Hosted Code**:
   - Bundle all executable JavaScript and WebAssembly locally inside the extension package. Never load remote `<script>` URLs, never rely on `eval`/`new Function`, and never weaken `content_security_policy.extension_pages`.
5. **Storage & Privacy Separation**:
   - Choose `chrome.storage.session` for sensitive/in-memory runtime state (clears on browser exit), `chrome.storage.local` for device-local user data, and `chrome.storage.sync` only for small non-sensitive preferences (subject to tight per-item/total quotas; never store tokens or PII in `sync`).
   - Never embed server-side LLM/backend API secrets inside an extension bundle — proxy sensitive calls through an authenticated backend service.
6. **Resilient Error Handling & Context Invalidation**:
   - Always catch rejected promises / check `chrome.runtime.lastError` on tab/runtime messaging (`"Receiving end does not exist"`, `"Extension context invalidated"` after reload/update), disconnect observers/timers cleanly on invalidation, and surface clear recovery UI.
7. **Layered Testing & Debugging**:
   - Keep domain logic, message routers, and storage reducers pure TypeScript/JS modules unit-tested with narrow in-memory `chrome.*` fakes (`unit-testing`).
   - Verify real manifest loading, service-worker wakeups, content-script injection, and messaging end-to-end against local fixture HTML pages in an unpacked Chromium test harness (`integration-testing`).

## 3. Common Failure Modes
- **Global Variable Amnesia**: Keeping scheduler queues or auth state in service-worker module globals loses state every time the worker idles out.
- **Unscoped `MutationObserver` Loops**: Observing `document.body` with `{ childList: true, subtree: true, attributes: true }` and mutating DOM inside the callback freezes the host tab.
- **Async `sendResponse` Drop**: Using `async` directly as an `onMessage` listener returns a Promise instead of `true` (in raw Chrome API), closing the message channel prematurely.
- **Orphaned Listeners After Extension Reload**: Content scripts left on open tabs throw `Extension context invalidated` unless guarded and cleaned up.

## 4. Verification & Evidence Requirements
Before concluding MV3 extension work, verify:
- [ ] `manifest.json` validates against MV3 rules with least-privilege `permissions`/`host_permissions` and zero remote-code CSP relaxations
- [ ] Service worker survives simulated idle termination/restart without losing persisted state or listeners
- [ ] Pure logic unit tests and negative tests (missing DOM nodes, invalidated context, unauthorized sender, storage quota/error) pass cleanly

## 5. Harness & Safety Boundaries
- This skill provides **advisory MV3 browser extension engineering guidance**, not a browser automation runtime or Harness gate.
- Never install unpacked extensions into unrelated user browser profiles, never exfiltrate user browsing data, and under Antigravity Harness V2 never self-authorize `feature_list.json` `status = "pass"`.
