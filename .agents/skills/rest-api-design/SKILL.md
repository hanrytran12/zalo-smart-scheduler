---
name: rest-api-design
description: "Design stable, backward-compatible HTTP/REST APIs and OpenAPI contracts covering resource modeling, status codes, consistent error envelopes, pagination, boundary validation, and atomic Idempotency-Key handling. Use when designing or reviewing REST endpoints. Don't use for FastAPI coding (fastapi), GraphQL, gRPC, or TypeScript types (typescript)."
---

# REST API Design

> Primary Type: `KNOWLEDGE` | Bundle: `backend` | License: `MIT` (Adapted from `addyosmani/agent-skills/skills/api-and-interface-design/SKILL.md`, see [LICENSE.txt](LICENSE.txt) and [NOTICE.txt](NOTICE.txt)).
> Grounded Standards (2026-12-03): [RFC 9110 HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), [RFC 9457 Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html), and [OpenAPI Specification 3.1](https://spec.openapis.org/oas/latest.html).

## 1. Scope & Activation Boundaries
- **Owns**: Language- and framework-agnostic HTTP/REST contract design — OpenAPI-first resource modeling, URI naming, HTTP method/status semantics, uniform error envelopes, request/response boundary validation, pagination/filtering, backward-compatible evolution, and atomic idempotency guarantees.
- **Composes with**: `fastapi` (Python/FastAPI implementation), `authentication-authorization` (AuthN/AuthZ & BOLA enforcement), `typescript` (client/server TypeScript interfaces & branded IDs), and `security-review` (code-level vulnerability auditing).
- **Out of Scope**: Framework-specific implementation (`fastapi`), GraphQL schemas, gRPC/Protobuf design, TypeScript type tricks (`typescript`), or OAuth/session auth internals (`authentication-authorization`).
- **On-Demand Reference**: Read [references/idempotency-pagination-and-errors.md](references/idempotency-pagination-and-errors.md) only when implementing atomic `Idempotency-Key` storage/replay, cursor vs. offset pagination contracts, or RFC 9457 error envelopes. Skip it for simple resource naming or status-code checks.

## 2. Core Design Principles
1. **Contract First & Hyrum's Law**: Define the OpenAPI/HTTP contract (inputs, outputs, error codes, pagination, headers) before coding. Every observable behavior — status code, field shape, ordering, and error code — becomes a de facto dependency once clients consume it. Never leak raw database rows or internal stack traces.
2. **Resource-Oriented Naming & Predictable Methods**:
   - Use plural nouns for collections (`/v1/orders`, `/v1/orders/{id}/items`), not RPC verbs (`/api/createOrder`).
   - Respect HTTP method semantics: `GET`/`HEAD` safe & idempotent; `PUT`/`DELETE` idempotent; `PATCH` partial update (update only supplied fields); `POST` non-idempotent unless protected by an atomic `Idempotency-Key`.
   - Separate **input payloads** (caller-supplied fields) from **output representations** (server-generated IDs, timestamps, derived state) to prevent mass-assignment bugs.
3. **Single Uniform Error Envelope**: Pick one structured error shape (such as RFC 9457 Problem Details or `{ error: { code, message, details, requestId } }`) and enforce it on every endpoint. Map HTTP statuses consistently (`400` malformed syntax, `401` unauthenticated, `403` forbidden, `404` missing or unauthorized-masked resource, `409` state/version conflict, `422` semantic validation failure, `429` rate limit with `Retry-After`, `5xx` opaque server failure).
4. **Validate Strictly at System Boundaries**: Validate every inbound request (path, query, headers, body) and every third-party upstream HTTP response before business logic trusts it. Do not scatter redundant ad-hoc validation across already-typed internal helpers.
5. **Additive Evolution & One-Version Rule**: Extend contracts by adding optional fields with safe defaults; never silently change field types, repurpose enum values, or remove fields in place. Prefer extending one live contract version over maintaining fractured parallel versions; reserve major path/media-type versions for unavoidable breaking shifts with explicit sunset headers.
6. **Paginate Every Unbounded Collection**: Never ship an unpaginated list endpoint. Enforce a server-side `maxPageSize` cap and deterministic sort tie-breaker (`createdAt DESC, id DESC`) from day one.
7. **Honour `Idempotency-Key` Atomically**: For retry-sensitive `POST` mutations (payments, orders, webhooks), accept a client-generated intent key, claim it atomically via a unique constraint (never `SELECT` then `INSERT`), verify payload hash equality (`422` on mismatch), handle in-flight duplicates deliberately (`409` / bounded wait / `202`), and retain keys longer than the longest retry/DLQ window.

## 3. Common Failure Modes
- **TOCTOU Idempotency Race**: Checking `if (!exists(key))` before inserting lets concurrent retries double-charge or double-create.
- **Unbounded Lists & Drifting Offset Pages**: Missing `limit` caps cause OOM/DoS; offset pagination under concurrent writes skips or duplicates items.
- **Mixed Error Formats**: Framework defaults returning plain text on `404` while handlers return custom JSON break typed SDK clients.
- **Reusing Domain Entities as Request DTOs**: Exposing `role` or `isAdmin` directly on an update model enables privilege escalation.

## 4. Verification & Evidence Requirements
Before finalizing a REST API design or review, verify:
- [ ] Every endpoint has explicit input/output/error schemas (OpenAPI or equivalent contract) with separated input/output DTOs
- [ ] All error paths return one consistent structured envelope and never leak stack traces or internal DB errors
- [ ] All collection endpoints enforce bounded pagination and deterministic ordering
- [ ] State-changing `POST` endpoints either enforce atomic `Idempotency-Key` + payload hash validation or explicitly document non-idempotency

## 5. Harness & Safety Boundaries
- This skill provides **advisory HTTP/REST contract guidance**, not a runtime gateway or Harness gate.
- Never silently break published client contracts or auto-deploy API specs without approval; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
