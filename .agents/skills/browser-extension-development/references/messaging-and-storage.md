# MV3 Cross-Context Messaging & Storage Contracts

> Load Condition: Read this reference only when designing typed message passing across content scripts, popups, side panels, service workers, and offscreen documents, or structuring `chrome.storage` sync/persistence (`browser-messaging` consolidated capability).

## 1. Typed Message Envelope Contract
Use a single versioned discriminated union shared across all extension contexts (never ad-hoc untyped `{ action: "doThing", data: any }`):
```ts
export type ExtensionRequest =
  | { type: "GET_STATUS"; version: 1 }
  | { type: "SCHEDULE_ITEM"; version: 1; payload: { id: string; runAtIso: string } };
```
- Validate every incoming message at runtime (not just via TypeScript casts) before acting — especially messages crossing from a content script or `externally_connectable` web page into the privileged service worker.

## 2. One-Time Messages vs. Long-Lived Ports
| Mechanism | Choose When | Pitfalls to Guard |
|-----------|-------------|-------------------|
| `chrome.runtime.sendMessage` / `chrome.tabs.sendMessage` | Request/response RPCs, state queries, single commands | In callback-style `onMessage`, **return `true` synchronously** before an async `sendResponse` (never mark the listener itself `async` without a synchronous wrapper); catch `"Receiving end does not exist"` cleanly |
| `chrome.runtime.connect` (`Port`) | Streaming progress updates or high-frequency bidirectional UI channels | Service worker idle timeout disconnects idle `Port`s — attach `port.onDisconnect` handlers and reconnect lazily with state resync |

## 3. Mandatory Sender Validation in Service Worker
Before executing any privileged operation inside `chrome.runtime.onMessage`:
1. Assert `sender.id === chrome.runtime.id`.
2. For content-script requests, verify `sender.tab?.id` and validate `sender.origin` / `sender.url` against an explicit origin allowlist.
3. Never expose generic proxy handlers (e.g., `"FETCH_URL"` or `"EVAL_SCRIPT"`) that let a compromised webpage abuse extension host permissions (confused-deputy vulnerability).

## 4. `chrome.storage` Selection & Schema Hygiene
- **`chrome.storage.session`**: Ephemeral runtime cache / transient tokens (in memory, cleared when browser closes; configure `setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` so content scripts cannot read sensitive session entries).
- **`chrome.storage.local`**: Durable local queues, cached drafts, user settings (`unlimitedStorage` only if justified).
- **`chrome.storage.sync`**: Small non-sensitive cross-device preferences only (`QUOTA_BYTES_PER_ITEM` = `8,192`B, total `102,400`B).
- **Versioning & Reactivity**: Store a `schemaVersion` key, run pure idempotent migrations in `chrome.runtime.onInstalled`, and keep popup/side-panel/content-script views synchronized via `chrome.storage.onChanged` rather than manual push chains.
