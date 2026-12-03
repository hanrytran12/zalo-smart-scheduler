# REST API Design — Idempotency, Pagination & Error Contracts

> Read this reference only when implementing atomic `Idempotency-Key` storage/replay, cursor vs. offset pagination contracts, or RFC 9457 error envelopes.

## 1. Atomic Idempotency-Key Protocol
1. **Key Source**: Client generates one stable key per user intent (e.g., UUIDv4 stored with the checkout intent, or deterministic `charge:v1:<orderId>`). Never generate a fresh key inside a retry loop.
2. **Atomic Claim**: Insert `{ idempotency_key, scope_owner, request_hash, status: "in_progress" }` guarded by a **database unique constraint** on `(scope_owner, idempotency_key)`.
3. **Conflict Branches on Unique Violation**:
   - Stored `request_hash !== hash(current_body)` -> return **`422 Unprocessable Content`** (`IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`). Never replay the old response!
   - Stored `status === "succeeded"` -> replay the stored HTTP status and response body verbatim.
   - Stored `status === "in_progress"` -> choose explicitly: **`409 Conflict`** with `Retry-After` (simplest/safest), bounded wait, or **`202 Accepted`** + status URL. Never execute a second side effect while the first call's outcome is unknown.
4. **Retention**: Key TTL must exceed the longest possible retry path (client retries + webhook retries + dead-letter queue replay window).

## 2. Cursor vs. Offset Pagination Decision Matrix

| Mode | Choose When | Trade-Offs |
|------|-------------|------------|
| **Cursor / Keyset** (`?cursor=<opaque>&limit=20`) | Feeds, event logs, large tables, or frequently mutated lists | Stable under concurrent inserts/deletes; O(log N) indexed seeks; no arbitrary page-jump |
| **Offset / Page** (`?page=1&pageSize=20`) | Small bounded admin tables requiring direct jump to page N | Simple UX, but drifts on concurrent writes and degrades at deep offsets |

- Always clamp `limit` / `pageSize` to a documented server maximum (e.g., default `20`, max `100`).
- Always sort with a deterministic unique tie-breaker (e.g., `(created_at DESC, id DESC)`).

## 3. Uniform Error Envelope (RFC 9457 Problem Details)
```json
{
  "type": "https://api.example.com/errors/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "One or more request fields failed validation.",
  "instance": "/v1/orders",
  "requestId": "req_01J9X...",
  "errors": [
    { "field": "items[0].quantity", "code": "MIN_VALUE", "message": "Must be at least 1" }
  ]
}
```
- Keep `type` / `code` machine-readable and stable; never instruct clients to parse human-readable `detail` strings.
- On `5xx`, log full diagnostics server-side keyed by `requestId` and return a generic opaque `detail` externally.
