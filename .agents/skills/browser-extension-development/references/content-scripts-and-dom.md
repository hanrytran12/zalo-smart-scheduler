# MV3 Content Scripts & Dynamic DOM Observation

> Load Condition: Read this reference only when injecting or debugging content scripts, encapsulating Shadow DOM UI, or observing dynamic webpage DOM mutations and SPA navigation (`content-script` & `dom-observation` consolidated capabilities).

## 1. Content Script Injection & World Isolation
- **Prefer Isolated World (`world: "ISOLATED"`, default)**: Keeps extension JS variables and prototypes separated from untrusted page scripts while still reading/mutating the DOM. Use `world: "MAIN"` only when strictly necessary and never pass privileged data directly to `MAIN` world.
- **Declarative vs. Programmatic Injection**:
  - Use `manifest.json` `content_scripts` only for deterministic, narrow host matches where persistent page presence is required.
  - Prefer `activeTab` + `chrome.scripting.executeScript` on user action whenever possible to minimize static host permissions.
- **Shadow DOM UI Encapsulation**: Mount injected extension UI inside a dedicated container element with `attachShadow({ mode: "open" })` (or `"closed"`) and scoped stylesheets so host-page CSS resets never break extension layout and extension styles never leak onto the host page.
- **Idempotent Mounting & SPA Cleanup**: Guard injection with a sentinel/marker check so re-injection never mounts duplicate UI; clean up injected nodes, event listeners, and observers on `pagehide`, SPA route transitions, or `Extension context invalidated`.

## 2. Safe Dynamic DOM Observation (`MutationObserver`)
1. **Scope Narrowly**: Attach `MutationObserver` to the **closest stable ancestor container** rather than `document.documentElement` or `document.body` whenever possible. Specify the minimal options (`{ childList: true, subtree: false }` instead of enabling `attributes` and `characterData` globally).
2. **Debounce & Batch Work**: Coalesce bursty DOM mutations with a microtask/debounce queue (`requestAnimationFrame` or short bounded timer) rather than running expensive DOM queries synchronously inside every mutation callback.
3. **Prevent Self-Triggering Loops**: Never mutate observed attributes/children unconditionally inside the observer callback — check a guard/flag or disconnect around extension-owned UI mutations.
4. **Resilient Selector Discipline**:
   - Prefer semantic attributes (`role`, `aria-*`, `data-testid`, landmark elements) over minified/hashed utility classes that break on every host-site deploy.
   - Isolate host-page selectors in one dedicated adapter module returning `Result | null` so missing selectors degrade gracefully with structured error diagnostics instead of crashing.
5. **Lifecycle Disconnection**: Always call `observer.disconnect()` on route unmount, tab unload, feature disable, or `chrome.runtime.id === undefined` (context invalidation) to prevent memory leaks.
