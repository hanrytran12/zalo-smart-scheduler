---
name: browser-extension-security
description: "Audit Manifest V3 browser extensions (read-only) for minimal permissions, CSP/no remote code, isolated-world XSS, message sender/confused-deputy flaws, secrets, and store privacy. Use for MV3 security audits. Don't use for MV3 feature coding (browser-extension-development) or backend audits (security-review)."
---

# Browser Extension Security (Manifest V3 Audit)

> Primary Type: `EVALUATION` | Bundle: `browser-extension` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [Chrome Extensions — Stay Secure](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure), [MV3 Content Security Policy](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy), [Declare Permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions), and [Chrome Web Store Privacy Policy](https://developer.chrome.com/docs/webstore/program-policies/privacy).

## 1. Scope & Activation Boundaries
- **Owns**: Read-only security and privacy auditing of Manifest V3 browser extensions — manifest permission minimization, CSP/remote-code compliance, content-script isolated-world vs. host-page trust boundaries, cross-context message sender & confused-deputy checks, storage/secret exposure, and Chrome Web Store data-handling compliance.
- **Composes with**: `browser-extension-development` (implementing approved MV3 remediations), `security-review` (auditing accompanying backend servers/APIs), and `authentication-authorization` (designing server-side auth behind extension backends).
- **Out of Scope**: Implementing MV3 extension features (`browser-extension-development`), general backend/fullstack vulnerability scans (`security-review`), or general code-style reviews (`code-review`).
- **On-Demand Reference**: Read [references/mv3-security-audit-checklist.md](references/mv3-security-audit-checklist.md) only when conducting a full multi-file MV3 manifest + messaging + privacy audit or formatting a structured audit report. Skip it for verifying a single manifest permission or sender check.

## 2. Five-Axis MV3 Security & Privacy Audit Workflow

### Axis 1 — Manifest Least-Privilege & Surface Area
Inspect `manifest.json` line by line:
- Flag broad `host_permissions` (`<all_urls>`, `*://*/*`, `https://*/*`) or static `permissions` (`tabs`, `cookies`, `scripting`, `webNavigation`, `storage`, `offscreen`) that exceed the extension's documented single purpose or could be replaced by `activeTab` / `optional_host_permissions`.
- Audit `web_accessible_resources` (overly broad `matches` expose extension fingerprinting or UI spoofing) and `externally_connectable` (wildcard origins allow untrusted sites to invoke background handlers).

### Axis 2 — CSP & Zero Remotely Hosted Code
- Verify `manifest_version === 3` and inspect `content_security_policy.extension_pages`.
- Flag any remote `<script>` URL, dynamic script injection from remote JSON/storage, `eval()`, `new Function()`, string-argument `setTimeout`, or unbundled executable code — all violate MV3 security guarantees and Chrome Web Store review rules.

### Axis 3 — Untrusted Webpage DOM & Isolated-World Boundaries
- Trace every piece of data read from a webpage DOM, URL, or `window.postMessage` into extension UI or background logic:
  - Flag `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, or unsanitized `href="javascript:..."` sinks fed by page text (extension-context XSS escalates to full extension privileges!).
  - Flag `world: "MAIN"` scripts or `window.postMessage` listeners that fail to check `event.source === window`, `event.origin`, and strict payload schema validation.

### Axis 4 — Cross-Context Message Sender & Confused-Deputy Checks
- Inspect every `chrome.runtime.onMessage`, `onMessageExternal`, and `onConnect` handler in the service worker:
  - Confirm `sender.id === chrome.runtime.id` (for internal handlers) and explicit `sender.origin` / `sender.tab?.url` allowlists where actions are site-scoped.
  - Flag **confused-deputy handlers** where a content script (reachable from an untrusted webpage) can instruct the service worker to fetch arbitrary URLs, execute scripts, read arbitrary cookies, or exfiltrate `chrome.storage` across unrelated origins.

### Axis 5 — Secrets, Storage, Transport & Store Privacy Compliance
- Flag hardcoded API keys, LLM tokens, or OAuth client secrets bundled in extension assets (anyone can unzip `.crx`/extension files).
- Check `chrome.storage` access tiers: ensure sensitive session tokens are not stored in `chrome.storage.sync` or readable by untrusted content scripts (verify `chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })`).
- Verify HTTPS-only transport, data minimization (collect only what is strictly needed for the extension's single user-facing purpose), explicit user consent before transmitting page content to external servers, and zero silent browsing-history exfiltration.

## 3. False-Positive Verification & Report Rules
1. Re-read exact `manifest.json` keys and source `file:line` call sites before reporting any finding.
2. Assign severity (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO`) and confidence (`High`, `Medium`, `Low`), citing exact `file:line`, attacker scenario, and concrete remediation patch **for human review only**.
3. Conclude every audit with: **"Review each finding and proposed patch before applying. Nothing has been modified."**

## 4. Verification & Evidence Requirements
Before delivering an MV3 security audit, verify:
- [ ] All 5 axes (`manifest.json`, CSP/remote code, DOM/isolated-world XSS, message sender/confused-deputy, secrets/storage/privacy) were inspected against actual files
- [ ] Every finding cites exact `file:line`, concrete exploit path, severity, confidence, and minimal non-destructive remediation
- [ ] Zero extension source or manifest files were modified during the audit

## 5. Harness & Safety Boundaries
- This skill provides **read-only advisory MV3 security audit methodology**, not a store-approval guarantee or Harness gate.
- Never auto-modify manifests/source code during an audit, never test exploits against live user accounts or production third-party websites, and under Antigravity Harness V2 never self-authorize `feature_list.json` `status = "pass"` outside `npx harness gate`.
