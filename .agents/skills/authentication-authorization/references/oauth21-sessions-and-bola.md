# AuthN & AuthZ — OAuth 2.1, Session vs. JWT & BOLA Verification

> Read this reference only when implementing OAuth 2.1 + PKCE flows, refresh-token rotation, cookie CSRF defenses, or multi-tenant BOLA/IDOR test matrices.

## 1. Session Cookies vs. JWT Decision Matrix

| Criterion | Server-Side Opaque Session Cookie | Signed JWT Access + Rotating Refresh |
|-----------|-----------------------------------|--------------------------------------|
| **Primary Fit** | Browser web apps / BFFs | Cross-service APIs, mobile/native clients, federated IdPs |
| **Immediate Revocation** | Native (delete session row/key) | Requires short TTL (`5–15m`) + refresh-token revocation list |
| **XSS Token Theft Risk** | Reduced (`HttpOnly` cookie unreadable by JS) | High if placed in `localStorage`/`sessionStorage` |
| **CSRF Requirement** | Mandatory (`SameSite=Lax/Strict` + Origin/Host check + anti-CSRF token on state changes) | Not needed for `Authorization: Bearer` headers (needed if stored in cookies) |
| **TLS Local Dev Caution** | Gate `Secure` cookie flag by TLS environment config so HTTP localhost tests work without disabling it in prod | Always enforce HTTPS in production |

## 2. OAuth 2.1 / OIDC + PKCE Checklist (RFC 9700)
1. Use **Authorization Code + PKCE (`code_challenge_method=S256`)** for both public and confidential clients; forbid Implicit (`response_type=token`) and Resource Owner Password grants.
2. Require **exact string match** for registered `redirect_uri` (no wildcards or open redirects).
3. Bind `state` (CSRF protection) and OIDC `nonce` (ID-token replay protection) to the user's browser session and verify both on callback.
4. Validate ID Token signature against provider JWKS (pinned key rotation), `iss`, `aud`, `exp`, `nonce`, and verified email status before linking accounts (never auto-link unverified emails to existing accounts!).
5. Rotate refresh tokens on every use; if a previously rotated refresh token is replayed, revoke the entire token family immediately.

## 3. Mandatory Authorization Test Matrix (BOLA / BFLA / Multi-Tenant)
For every protected resource endpoint, include automated tests for all 5 actors:
1. **Anonymous (No Credentials)** -> `401 Unauthorized`.
2. **Authenticated Owner (Tenant A, User 1)** -> `200`/`201`/`204` success.
3. **Authenticated Peer (Tenant A, User 2 — non-owner)** -> `403 Forbidden` or `404 Not Found` (zero leakage of resource metadata).
4. **Cross-Tenant Actor (Tenant B, Admin)** -> `403`/`404` (tenant isolation holds even for another tenant's admin).
5. **Privilege Escalation / Mass Assignment** -> Sending `{ "role": "admin", "tenantId": "other" }` in a normal user update is rejected (`422`) or stripped by strict DTOs.
