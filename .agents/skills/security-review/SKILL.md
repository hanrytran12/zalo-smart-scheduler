---
name: security-review
description: "Perform read-only data-flow codebase security audits covering injection, auth/BOLA, secrets, SSRF, path traversal, crypto, and supply-chain risks with false-positive verification and human-approved patch proposals. Use for security audits. Don't use for general code review (code-review) or MV3 audits (browser-extension-security)."
---

# Security Review

> Primary Type: `EVALUATION` | Canonical Owner: `security` (shared with `core`) | License: `MIT / Apache-2.0` (Adapted from `github/awesome-copilot/skills/security-review/SKILL.md` and `openai/skills/skills/.curated/security-best-practices/SKILL.md`; see [LICENSE.txt](LICENSE.txt) and [NOTICE.txt](NOTICE.txt)).

## 1. Scope & Activation Boundaries
- **Owns**: Holistic, read-only codebase security auditing — tracing untrusted inputs across files to dangerous sinks, auditing dependencies and secret exposure, verifying exploitability to eliminate false positives, assigning severity and confidence ratings, and proposing concrete patches **strictly for human approval**.
- **Composes with**: `code-review` (general correctness/maintainability review), `authentication-authorization` (designing OAuth/session/RBAC flows), and `browser-extension-security` (Manifest V3 extension permissions, CSP, and isolated-world security audits).
- **Out of Scope**: General style/readability/architecture code reviews (`code-review`), greenfield auth architecture design (`authentication-authorization`), Manifest V3 extension-specific security audits (`browser-extension-security`), or silently mutating application source code during a review.
- **On-Demand Reference**: Read [references/dataflow-and-vuln-checklist.md](references/dataflow-and-vuln-checklist.md) only when conducting a full multi-file audit across vulnerability categories, secret heuristics, or structuring a detailed security audit report. Skip it for targeted single-endpoint vulnerability verification.

## 2. Six-Step Security Audit Workflow

### Step 1 — Resolve Scope & Detect Stack
Confirm target files/directories (whole repo if unspecified). Identify languages, frameworks, lockfiles, and trust boundaries (frontend, backend, API edges, storage, subprocesses, CI/IaC) from actual repository files — never guess the stack.

### Step 2 — Dependency & Secrets Triage
- Inspect lockfiles/manifests (`package.json`/`package-lock.json`, `pyproject.toml`/`requirements.txt`, `go.sum`, `Cargo.lock`) for deprecated cryptographic libraries, unpinned/untrusted packages, or known vulnerable versions (mark CVE status honestly as `UNKNOWN` if offline/unverified).
- Scan source, config, CI workflows, Dockerfiles, and `.env` files for hardcoded API keys, private keys, DB credentials, cloud tokens, or accidentally committed secrets.

### Step 3 — Cross-File Data-Flow Analysis
Reason like a security researcher rather than running naive regex matching. Trace untrusted inputs (HTTP params, headers, bodies, cookies, uploads, webhook payloads, third-party API responses, LLM outputs) **across files** to dangerous sinks:
- **Injection**: SQL/ORM raw interpolation, HTML/DOM XSS, shell/command execution, template injection, header/log injection.
- **AuthN & Access Control**: Missing auth middleware, BOLA/IDOR (missing tenant/owner check), BFLA (missing role check), weak JWT verification (`alg: none`, unverified `decode`), CSRF on cookie-auth endpoints, mass assignment.
- **File, Network & Data Handling**: Path/symlink/junction traversal, SSRF to internal metadata IPs, unsafe deserialization, XXE, PII/secret leakage in logs or error envelopes.
- **Cryptography & Logic**: Weak hashes (`MD5`/`SHA-1` for passwords/tokens), predictable PRNG (`Math.random()` for secrets), hardcoded salts/IVs, TOCTOU race conditions (e.g., non-atomic idempotency/balance checks), small predictable public IDs where enumeration leaks sensitive scale.

### Step 4 — Mandatory Self-Verification (False-Positive Gate)
For **every** candidate finding before reporting:
1. Re-read the exact file lines and callers/middleware upstream.
2. Confirm whether validation, parameterization, auth middleware, or framework auto-escaping already neutralizes the path.
3. Respect practical deployment context: do **not** report missing TLS or HSTS on local dev fixtures when TLS is terminated by an upstream proxy, and avoid breaking local HTTP dev by blindly flagging configurable `Secure` cookie toggles without checking production defaults.
4. Discard unverified guesses or downgrade unproven concerns to `INFO` with `Low` confidence.

### Step 5 — Emit Evidence-Backed Findings Report
Use exact severity ratings (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `INFO`) and confidence levels (`High`, `Medium`, `Low`):
- Start with a **Summary Table** (counts by severity + exact scope scanned; if clean, state `"No vulnerabilities found"` with exact scanned paths).
- Group findings by category. Every finding **must** cite exact `file:line`, vulnerable snippet, plain-English attacker impact (1 sentence for `CRITICAL`/`HIGH`), and why upstream controls do not mitigate it.

### Step 6 — Propose Patches (Human Approval Gate Only)
For every `CRITICAL` and `HIGH` finding, include a minimal before/after patch preserving existing code style and avoiding functional regressions:
- Guard untrusted input types and error paths explicitly (e.g., reject non-string query arrays, handle missing resources cleanly with `404`), use canonical symlink-safe containment (`realpath` + path-separator check) on filesystem sinks, prefer non-blocking async I/O inside async request handlers, and add a concise inline comment stating the enforced security invariant.
Always conclude with: **"Review each patch before applying. Nothing has been modified."**

## 3. Verification & Evidence Requirements
Before delivering a security review, verify:
- [ ] Every finding cites an inspected `file:line`, concrete data flow (source -> sink), severity, and confidence rating
- [ ] Every finding passed the Step 4 false-positive verification pass (no vague `"might be vulnerable"` claims)
- [ ] Zero repository source files were edited during the audit unless the user separately authorizes remediation

## 4. Harness & Safety Boundaries
- This skill provides **read-only advisory security review methodology**, not an automated exploit tool or Harness gate.
- Never auto-apply security patches, never run active exploitation against external hosts, and under Antigravity Harness V2 never edit application code while acting as Evaluator or self-authorize `feature_list.json` `status = "pass"` outside `npx harness gate`.
