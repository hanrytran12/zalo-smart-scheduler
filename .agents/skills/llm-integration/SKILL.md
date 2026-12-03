---
name: llm-integration
description: "Integrate LLM APIs model-agnostically with clean provider adapters, timeouts, bounded retries, streaming cancellation, token/cost caps, fallback routing, and observability. Use when wiring LLM calls into backend or agent software. Don't use for JSON schema parsing/repair (structured-output) or prompt wording (prompt-engineering)."
---

# LLM Integration

> Primary Type: `KNOWLEDGE` | Bundle: `ai-engineering` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [RFC 9110 HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), [OpenTelemetry GenAI Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/gen-ai/), and [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/).

## 1. Scope & Activation Boundaries
- **Owns**: Model-agnostic LLM client architecture, provider adapter boundaries, deterministic-vs-agentic architecture selection, request/stream timeouts, bounded retries with jitter, SSE/async-iterator streaming cancellation, concurrency/rate-limit/cost guardrails, fallback policies, and safe telemetry.
- **Composes with**: `structured-output` (schema design, constrained decoding, parsing, validation, and malformed-output repair), `prompt-engineering` (prompt templates and untrusted-input separation), `context-engineering` (context budgeting), and `llm-evaluation` (offline/regression benchmarking).
- **Out of Scope**: Schema design or malformed JSON repair (`structured-output`), prompt template wording (`prompt-engineering`), context window curation (`context-engineering`), or offline dataset grading (`llm-evaluation`).
- **On-Demand Reference**: Read [references/resilience-and-streaming.md](references/resilience-and-streaming.md) only when implementing retry/backoff state machines, streaming abort/backpressure handlers, fallback routing, or token/cost circuit breakers. Skip it for simple single-shot client wiring.

## 2. Deterministic Workflow vs. Agentic Loop Gate
Before wiring an LLM call, justify why deterministic code is insufficient and choose the **simplest execution topology** that solves the problem:

| Topology | Choose When | Avoid When |
|----------|-------------|------------|
| **Deterministic Code (No LLM)** | Rules, SQL, regex, schema validation, math, or static routing suffice | Genuine unstructured language understanding or synthesis is required |
| **Single-Shot / Fixed Pipeline** | Input -> fixed steps -> validated output (classification, extraction, summarization) | Task genuinely requires dynamic multi-step tool discovery |
| **Bounded Agentic Loop** | Next tool/action genuinely depends on intermediate observations; enforce explicit `maxSteps`, `maxTokens`, `wallClockMs`, and stop conditions | A fixed 2-step workflow would be faster, cheaper, and more testable |

Never default to autonomous multi-agent loops where a deterministic pipeline or single structured call achieves higher reliability at lower cost.

## 3. Core Integration Invariants
1. **Thin, Model-Agnostic Adapter Boundary**: Isolate vendor SDKs behind one narrow internal interface (`generate(request, signal)` / `stream(request, signal)`). Read model IDs, base URLs, API keys, and capability flags (`supportsStreaming`, `supportsJsonSchema`, `maxContextTokens`) from configuration — never hardcode a single vendor model name across business logic.
2. **Explicit Multi-Tier Timeouts & Cancellation**: Propagate `AbortSignal` / context deadlines end-to-end. Enforce connect timeout, time-to-first-token (TTFT) timeout, and total request wall-clock timeout so stalled streams never leak sockets or worker threads.
3. **Retry Only Transient Failures**: Retry `429`, `500/502/503/504`, and transient network resets with bounded attempts (`<= 3`), exponential backoff + full jitter, and strict respect for HTTP `Retry-After`. **Never** blindly retry `400`, `401`, `403`, `404`, `422`, context-length overflow, or client-initiated aborts.
4. **Streaming Hygiene**: Handle partial chunks, mid-stream errors, and client disconnects cleanly; always close upstream response bodies in `finally` blocks; never buffer unbounded streams in memory without a byte/token ceiling.
5. **Cost, Rate-Limit & Concurrency Guardrails**: Bound concurrent outbound LLM calls (semaphore/queue), cap `max_output_tokens` per call, enforce per-request and per-tenant token/cost budgets, and define explicit degraded fallbacks (cached result, smaller configured tier, or clean `503` error) instead of silent runaway spend.
6. **Secret & Telemetry Hygiene**: Keep LLM credentials strictly server-side (never bundle API keys in browsers/extensions/clients). Emit structured GenAI telemetry (`requestId`, `provider`, `model`, `latencyMs`, `ttftMs`, `inputTokens`, `outputTokens`, `finishReason`, `errorClass`) while redacting secrets and user PII by default.

## 4. Common Failure Modes
- **SDK Leakage**: Importing vendor SDK response objects directly into domain services makes model swaps and unit testing brittle.
- **Retry Storms**: Retrying `429` without jitter or circuit breaking amplifies outages and multiplies spend.
- **Unchecked `finishReason`**: Treating `length` (truncated output) or `content_filter` as a normal completion instead of a structured failure mode.
- **Orphaned Streams**: Failing to abort upstream HTTP streams when downstream HTTP/UI clients disconnect.

## 5. Verification & Evidence Requirements
Before concluding LLM integration work, verify with runnable tests using local stubs/fakes (no live paid API calls in default CI):
- [ ] Happy-path and streaming tests verify normalized responses, token accounting, and `finishReason` handling
- [ ] Negative tests verify timeout abort, `429`/`503` bounded retry with `Retry-After`, non-retry of `400`/`401`, and `max_output_tokens` / budget enforcement
- [ ] Config audit confirms zero hardcoded vendor keys or single-vendor lock-in inside domain logic

## 6. Harness & Safety Boundaries
- This skill provides **advisory LLM integration engineering guidance**, not a runtime provider proxy or Harness gate.
- Never install paid SDKs, call live paid LLM endpoints, download local model weights, or expose API credentials without explicit human authorization; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
