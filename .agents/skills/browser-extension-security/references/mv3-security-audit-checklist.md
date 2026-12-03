# MV3 Security Audit — Severity Rubric & Finding Checklist

> Load Condition: Read this reference only when running a full multi-file MV3 manifest, messaging, and store privacy audit or formatting a structured audit report.

## 1. MV3 Severity Classification

| Severity | Criteria | MV3 Examples |
|----------|----------|--------------|
| **CRITICAL** | Remote code execution, extension-context XSS with privileged APIs, or arbitrary cross-origin data theft | `innerHTML` with webpage text in popup/sidePanel, confused-deputy `FETCH_ANY_URL` handler, remote JS execution, hardcoded production secret key |
| **HIGH** | Over-privileged confused deputy, unvalidated external messaging, or sensitive credential leakage | Unchecked `onMessageExternal` with broad `externally_connectable`, secrets stored in `chrome.storage.sync` or content-script-accessible `session`, `<all_urls>` + unconsented page scraping |
| **MEDIUM** | Excessive permission scope or weak boundary hygiene | Static `host_permissions` where `activeTab` suffices, broad `web_accessible_resources` exposing all assets to `<all_urls>`, missing `event.origin` check on `window.postMessage` |
| **LOW** | Defense-in-depth / hygiene improvements | Missing runtime schema validation on internal messages, verbose debug logs echoing page URLs |
| **INFO** | Policy/disclosure reminder | Store privacy disclosure alignment check before Chrome Web Store submission |

## 2. Manifest & Code Red-Flag Scan List
1. `manifest.json`: Check `permissions`, `optional_permissions`, `host_permissions`, `content_scripts[].matches`, `web_accessible_resources`, `externally_connectable`, and `content_security_policy`.
2. **DOM Sinks**: `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, dynamic `<script>` creation, unvalidated `javascript:` links.
3. **Messaging**: Missing `sender.id === chrome.runtime.id`, missing `sender.origin` / `sender.tab` validation, unvalidated dynamic URLs passed to `fetch()` or `chrome.scripting.executeScript`.
4. **Storage & Secrets**: Hardcoded `Bearer` / API keys in bundled JS, `chrome.storage.sync` holding sensitive data, `chrome.storage.session` left accessible to `TRUSTED_AND_UNTRUSTED_CONTEXTS`.
5. **Privacy**: Transmitting raw webpage DOM/messages to external endpoints without explicit user action, minimal field scoping, and HTTPS.

## 3. Audit Finding Output Template
```markdown
### [MV3-SEC-001] <Severity> (<Confidence>) — <Short Title>
- **Axis**: <Manifest | CSP/Remote Code | DOM/XSS | Messaging/Confused Deputy | Secrets/Privacy>
- **Location**: `<path/to/file>:<line>`
- **Exploit Path**: <How a malicious webpage or attacker abuses this weakness.>
- **Proposed Remediation (Not Applied)**: <Minimal manifest/code fix>
```
