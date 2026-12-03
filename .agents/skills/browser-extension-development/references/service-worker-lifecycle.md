# MV3 Service Worker Lifecycle, Alarms & Offscreen Documents

> Load Condition: Read this reference only when implementing background service worker event listeners, persistent state rehydration, `chrome.alarms` scheduling, or `chrome.offscreen` documents (`browser-service-worker` consolidated capability).

## 1. Ephemeral Execution Model
Chrome terminates MV3 service workers after `~30 seconds` of inactivity (or `5 minutes` for a single pending event/fetch). Design every handler assuming the worker can restart cleanly at any moment:
1. **Top-Level Synchronous Listener Registration**: Register `chrome.runtime.onInstalled`, `chrome.runtime.onStartup`, `chrome.runtime.onMessage`, `chrome.alarms.onAlarm`, and `chrome.storage.onChanged` synchronously on the first tick of module evaluation — never inside an `async` callback or after `await`.
2. **Zero Durable In-Memory Globals**: Treat top-level `let cache = ...` strictly as a best-effort hot cache backed by `chrome.storage.session` or `chrome.storage.local`. Rehydrate on demand before mutating state.
3. **Avoid Race Conditions on Rehydration**: Serialize read-modify-write storage updates (per-key promise queue or atomic structured records) so concurrent alarms/messages do not clobber each other.

## 2. Reliable Scheduling with `chrome.alarms`
- Replace long `setTimeout` / `setInterval` timers (which die when the worker terminates) with `chrome.alarms.create(name, { when })` or `{ periodInMinutes }`.
- Remember Chrome enforces minimum alarm granularity (`>= 30` seconds for unpacked/packed schedules depending on version; check docs when sub-minute precision is required) and always persist the underlying schedule target timestamp in `chrome.storage.local` so missed alarms during browser shutdown can be reconciled cleanly on `chrome.runtime.onStartup`.
- Never execute a side-effecting scheduled job twice: record idempotent execution state (`status: "pending" | "running" | "done" | "failed"`) in storage before dispatching.

## 3. When to Use `chrome.offscreen` Documents
Service workers lack DOM APIs (`DOMParser`, `<canvas>`, `Audio`, `Clipboard` legacy APIs). When genuinely needed:
- Request the `"offscreen"` permission and create **one** minimal offscreen document with the exact narrow `reasons[]` enum (`DOM_PARSER`, `AUDIO_PLAYBACK`, etc.) and explicit `justification`.
- Check `chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })` before creating to avoid duplicate-creation errors, and close the offscreen document promptly when its work finishes.
