---
name: authentication-authorization
description: "Design secure authentication and authorization: OAuth 2.1/OIDC with PKCE, HttpOnly session cookies vs. JWTs, Argon2id hashing, RBAC/ABAC, and per-request BOLA/IDOR ownership checks. Use when designing or coding auth flows. Don't use for repo security audits (security-review) or REST naming (rest-api-design)."
---

# Authentication & Authorization

> Primary Type: `KNOWLEDGE` | Bundle: `backend` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [OWASP API Security Top 10 (API1:2023 BOLA)](https://owasp.org/API-Security/), and [RFC 9700 — Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700.html).

## 1. Scope & Activation Boundaries
- **Owns**: Designing and implementing framework-agnostic authentication (proving who the principal is) and authorization (proving what the principal may act upon) — credential storage, session cookies vs. JWT selection, OAuth 2.1/OIDC + PKCE, MFA/revocation, RBAC/ABAC policy design, and per-request object/property-level authorization (BOLA/IDOR and BFLA prevention).
- **Composes with**: `rest-api-design` (HTTP `401`/`403`/`404` API contracts), `fastapi` (FastAPI `Depends()` auth wiring), and `security-review` (cross-file data-flow vulnerability audits).
- **Out of Scope**: Full-codebase vulnerability scanning across XSS/SQLi/secrets (`security-review`), REST pagination/URI naming (`rest-api-design`), or browser-extension manifest audits (`browser-extension-security`).
- **On-Demand Reference**: Read [references/oauth21-sessions-and-bola.md](references/oauth21-sessions-and-bola.md) only when implementing OAuth 2.1 + PKCE flows, refresh-token rotation, CSRF protection for cookie sessions, or multi-tenant BOLA/IDOR test matrices. Skip it for simple role-guard checks.

## 2. Core Security Invariants
1. **Default Deny (Fail Closed)**: Every non-public route requires explicit authentication and authorization enforcement. Missing policy definitions, malformed tokens, expired keys, or unavailable identity providers must reject with `401`/`403` — never silently fall back to guest or admin privileges.
2. **Never Confuse AuthN with AuthZ**: Validating a session cookie or JWT proves *identity* only. Every endpoint accessing a specific record **must** enforce object-level authorization (`record.ownerId === actor.id` or tenant-scoped query `WHERE id = $1 AND tenant_id = $2`) on the server — preventing Broken Object-Level Authorization (BOLA/IDOR).
3. **Never Trust Client-Supplied Identity or Roles**: Derive `actorId`, `tenantId`, and `roles` strictly from the verified server-side session or cryptographically verified token claims — never from request bodies, query params, or unverified headers (`X-User-Id`).
4. **Password & Secret Hygiene**:
   - Hash passwords with memory-hard KDFs (**Argon2id** preferred, or **scrypt** / properly configured **bcrypt**) using a unique cryptographic salt per password. Never use `MD5`, `SHA-1`, or unsalted/fast `SHA-256` for passwords.
   - Generate session IDs, reset tokens, and CSRF tokens with a CSPRNG (`>= 128` bits entropy), hash reset/API tokens before DB storage, and compare secrets in constant time.
   - Return generic login/reset errors (`"Invalid credentials"`) to avoid account enumeration, and rate-limit login, MFA, and password-reset endpoints.
5. **Choose Session Cookies vs. JWT Deliberately**:
   - **Browser Web Apps (Default)**: Prefer **opaque server-side session IDs** in `HttpOnly`, `SameSite=Lax` (or `Strict`), `Secure` (over TLS; configurable for non-TLS localhost) cookies paired with CSRF defense — instant server-side revocation and zero token bloat.
   - **Stateless APIs / Cross-Service Tokens**: Use short-lived JWT access tokens (`5–15 min`), explicit `alg` allowlist (reject `alg: none` and asymmetric/HMAC confusion), strict validation of `exp`, `nbf`, `iss`, and `aud`, plus server-tracked rotating refresh tokens with reuse detection. Never store long-lived bearer tokens in `localStorage` if XSS impact must be minimized.
6. **OAuth 2.1 / OIDC Security Baseline (RFC 9700)**: Always require **Authorization Code Flow with PKCE (`S256`)** (never Implicit or Password grant), exact-string `redirect_uri` matching, CSRF `state` validation, OIDC `nonce` verification, and server-side token exchange.

## 3. Common Failure Modes
- **IDOR / BOLA via Predictable IDs or Missing Ownership Filter**: Fetching `SELECT * FROM invoices WHERE id = $1` without checking `tenant_id` / `owner_id`.
- **JWT Verification Shortcuts**: Calling `jwt.decode()` instead of `jwt.verify()`, omitting `algorithms: ["RS256"]` allowlist, or failing to check `aud`/`iss`.
- **Missing Session Rotation & Revocation**: Not rotating session IDs on login/privilege change (session fixation) or failing to invalidate active sessions on password reset/role downgrade.
- **Broken Function-Level Authorization (BFLA)**: Hiding admin buttons in UI while leaving `/api/admin/*` endpoints checking only "is logged in" instead of "has admin role".

## 4. Verification & Evidence Requirements
Before concluding auth implementation or design work, verify with automated tests:
- [ ] Unauthenticated requests to protected routes return `401`; authenticated non-owners attempting another user's/tenant's resource (BOLA/IDOR) return `403` or `404`
- [ ] Non-privileged users invoking privileged endpoints (BFLA) return `403`
- [ ] Expired, tampered, wrong-audience, and `alg: none` tokens are rejected; login rotates session IDs and password reset invalidates prior sessions
- [ ] Password storage tests confirm Argon2id/scrypt hashing with per-user salts and zero plaintext logging

## 5. Harness & Safety Boundaries
- This skill provides **advisory authentication and authorization engineering guidance**, not a penetration-testing tool or Harness gate.
- Never hardcode live secrets, disable auth checks to pass tests, or auto-apply auth refactors without verification; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
