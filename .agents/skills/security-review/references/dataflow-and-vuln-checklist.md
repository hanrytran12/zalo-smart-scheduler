# Security Review — Data-Flow Categories & Report Format

> Read this reference only when running a full multi-file security audit or formatting a structured multi-finding security report.

## 1. Severity & Confidence Rubric

| Severity | Criteria | Examples |
|----------|----------|----------|
| **CRITICAL** | Direct, unauthenticated or low-friction breach of confidentiality, integrity, or execution | SQLi, command injection/RCE, auth bypass, committed production root/signing secret |
| **HIGH** | Serious exploitable flaw with clear attacker path | Stored/reflected XSS, BOLA/IDOR cross-tenant read/write, SSRF to internal network, path traversal write |
| **MEDIUM** | Exploitable under specific conditions or chaining | Missing CSRF on cookie mutation, weak password KDF, open redirect, missing rate limit on auth/reset |
| **LOW** | Defense-in-depth weakness with limited direct exploitability | Verbose stack trace in `500` response, predictable sequential public IDs exposing count |
| **INFO** | Observation or unverified note (not a confirmed vulnerability) | Documented intentional project override, dependency version requiring offline CVE verification |

## 2. High-Signal Source-to-Sink Audit Checklist
- **SQL & NoSQL**: Template literals / string concatenation inside raw SQL, dynamic `ORDER BY` column names without allowlist, unvalidated Mongo/NoSQL operator objects (`$ne`, `$gt`).
- **Command & Process Execution**: Shell-interpolated strings passed to child-process shells; always prefer argument arrays (`execFile`/`spawn` with `shell: false`) and strict allowlists.
- **Filesystem & Archive Extraction**: User-supplied paths joined via `path.join` without containment verification (`path.resolve` + `realpathSync` check against symlinks/junctions and Windows drive/UNC prefixes).
- **Web & Frontend**: Unsafe raw HTML sinks (`innerHTML`, `dangerouslySetInnerHTML`), unvalidated `javascript:`/`data:` URLs in `href`/`src`, wildcard `postMessage` origins without `event.origin` verification.
- **Secrets & Config**: High-entropy tokens, `BEGIN PRIVATE KEY`, embedded DB URI passwords, secrets echoed into debug logs or frontend bundles.
- **Business Logic & Concurrency**: Non-atomic check-then-act on balances/coupons/idempotency keys, negative quantities/amounts bypassing totals.

## 3. Finding Card Template
```markdown
### [SEC-001] <Severity> (<Confidence>) — <Short Title>
- **Category**: <e.g. Access Control / BOLA>
- **Location**: `<path/to/file.ext>:<startLine>-<endLine>`
- **Impact**: <One sentence describing what an attacker can accomplish.>
- **Data Flow**: `<entry point>` -> `<intermediate transform>` -> `<dangerous sink>`
- **Verification**: <Why middleware/validation does not prevent exploitation.>
- **Proposed Patch (Not Applied)**:
  <minimal before/after diff preserving style and checking regressions>
```
