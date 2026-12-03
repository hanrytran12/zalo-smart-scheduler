# LLM Integration — Resilience, Streaming & Cost Guardrails

> Read this reference only when implementing retry/backoff state machines, SSE/streaming cancellation, fallback routing, or token/cost circuit breakers.

## 1. Error Classification & Retry Matrix

| Failure Class | Typical Signal | Retry? | Required Action |
|---------------|----------------|--------|-----------------|
| Rate limit | HTTP `429` | Yes (bounded) | Honor `Retry-After` header; apply full jitter; trip concurrency throttle |
| Upstream transient | HTTP `500`, `502`, `503`, `504`, `ECONNRESET`, `ETIMEDOUT` | Yes (bounded `<= 3`) | Exponential backoff (`base * 2^attempt` + jitter); cap total retry window |
| Auth / Permission | HTTP `401`, `403` | **No** | Fail fast; surface redacted config error; alert operator |
| Bad Request / Context Overflow | HTTP `400`, `422`, context-length exceeded | **No** (same payload) | Truncate/compact context explicitly or return validation error |
| Client Abort / Deadline | `AbortError`, deadline exceeded | **No** | Abort upstream socket cleanly; release concurrency slot immediately |
| Truncation / Refusal | `finishReason: "length"` or `"content_filter"` | Do not blindly retry | Route to explicit truncation/abstain handling (or `structured-output` repair if appropriate) |

## 2. Streaming Cancellation & Partial-Output Pattern
1. Bind an `AbortController` to both the downstream caller disconnect event and an overall stream timeout + idle inter-token timeout (e.g., fail if no token arrives for `15–30s`).
2. Emit typed stream events internally: `{ type: "delta", text }`, `{ type: "usage", inputTokens, outputTokens }`, `{ type: "done", finishReason }`, `{ type: "error", code, retryable }`.
3. Never treat a mid-stream disconnect as `done`; mark persisted artifacts as `incomplete` or discard partial state atomically.
4. Always wrap stream consumption in `try { ... } finally { await reader.cancel(); releasePermit(); }`.

## 3. Fallback & Circuit-Breaker Discipline
- **Circuit Breaker**: Track sliding-window failure rate per provider/model endpoint. Open circuit on sustained `5xx`/timeouts and probe via half-open requests rather than queuing unlimited work.
- **Explicit Fallback Policy**: Only fall back to a secondary configured model when both models pass the same capability requirements (e.g., context window, structured-output support, and evaluation bar in `llm-evaluation`). Record the fallback model in telemetry so quality regressions remain visible.
- **Budget Enforcement**: Estimate worst-case cost (`inputTokens * inRate + maxOutputTokens * outRate`) before dispatching; enforce hard caps per request, per session/loop, and per tenant.

## 4. Minimal GenAI Observability Fields (Redacted by Default)
Log one structured event per call containing: `traceId`, `operationName`, `provider`, `configuredModel`, `actualModel`, `attemptCount`, `ttftMs`, `totalMs`, `inputTokens`, `outputTokens`, `finishReason`, `status`, `errorCode`. Keep raw prompt/response body capture **opt-in** and PII-scrubbed.
