---
name: structured-output
description: "Design typed structured LLM outputs: JSON Schema/Pydantic/Zod, constrained decoding, parsing, schema and semantic validation, repair retries, and schema evolution. Use across LLM apps, RAG, extraction, and tool calling. Don't use for API retries/streaming (llm-integration) or prompt wording (prompt-engineering)."
---

# Structured Output

> Primary Type: `KNOWLEDGE` | Bundle: `ai-engineering` | License: `Apache-2.0` (Original research-driven AntiKit skill; preserved as an independent V1 skill per Gate A Decision A3).
> Grounded Standards (2026-12-03): [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12), [Pydantic v2 Documentation](https://docs.pydantic.dev/latest/), and [Zod Documentation](https://zod.dev/).

## 1. Scope & Activation Boundaries
- **Owns**: End-to-end typed structured generation contracts across LLM applications, RAG citation payloads, extraction pipelines, agents, and tool-calling systems — covering LLM-friendly schema design, capability-detected constrained decoding, output extraction/parsing, syntactic schema validation, domain semantic validation, malformed-output handling, bounded repair retries, and backward-compatible schema evolution.
- **Composes with**: `llm-integration` (HTTP transport, timeouts, streaming, provider adapters), `prompt-engineering` (task instructions and injection delimiters), and `llm-evaluation` (measuring schema compliance and semantic accuracy).
- **Out of Scope**: Provider HTTP clients, rate limits, or SSE transport (`llm-integration`), narrative prompt authoring (`prompt-engineering`), context budgeting (`context-engineering`), or offline grading harnesses (`llm-evaluation`).
- **On-Demand Reference**: Read [references/validation-retry-and-evolution.md](references/validation-retry-and-evolution.md) only when implementing malformed-output repair loops, cross-provider constrained-decoding fallbacks, semantic validators, or versioned schema migrations. Skip it for straightforward schema modeling.

## 2. Core Engineering Invariants

### 1. Design Schemas for Reliable Generation
- Keep object hierarchies **flat and explicit**; avoid deeply nested recursive structures or open-ended dynamic maps where models drop keys.
- Use strict closed objects (`additionalProperties: false` in JSON Schema, `extra="forbid"` in Pydantic v2, `.strict()` in Zod) at contract boundaries unless an explicit extension envelope is required.
- Put concise, unambiguous `description` metadata on every non-obvious field, use closed `enum` / discriminated union (`kind`/`type`) tags for variants, and declare explicit nullable/abstain fields (`status: "found" | "not_found" | "ambiguous"`, nullable values) so the model never fabricates required fields when evidence is absent.
- Stick to the **portable JSON Schema subset** when targeting constrained decoding across providers (avoid unsupported keywords such as `patternProperties`, complex `oneOf` overlaps, or remote `$ref` URIs).

### 2. Detect Constrained Decoding Capabilities Explicitly
Select the strongest generation mechanism verified for the configured model/runtime instead of assuming one universal API:
1. **Native Constrained Decoding / Grammar-Guided JSON Schema** (preferred when supported): guarantees syntactic JSON conformance at token-sampling time; **never** guarantees semantic truth or grounding.
2. **Tool / Function-Call Parameter Schema**: useful when invoking actions or when native response-format JSON Schema is unavailable.
3. **Prompt-Guided JSON + Strict Deterministic Extraction**: fallback for models without grammar enforcement; requires strict fence stripping, JSON parsing, and bounded repair.

### 3. Parse Defensively & Handle Truncation First
- Check `finishReason` **before** parsing: if `finishReason === "length"`, classify as **output truncation** (increase `max_output_tokens`, shrink task granularity, or chunk input) — do **not** treat truncated JSON as a prompt formatting failure.
- Strip accidental markdown code fences or surrounding prose deterministically; reject ambiguous multi-object payloads rather than guessing via brittle regexes.
- Avoid silent type coercion that hides bugs (e.g., coercing `"N/A"` to `0` or arbitrary strings to `true`).

### 4. Enforce Two-Stage Validation (Schema + Semantic)
Never trust raw model output — even under native constrained decoding:
- **Stage 1 — Schema Validation**: Validate strictly with Pydantic v2, Zod, or JSON Schema Draft 2020-12 (`required`, types, enums, bounds, formats).
- **Stage 2 — Semantic & Grounding Validation**: Verify cross-field invariants that JSON Schema cannot express (e.g., `endDate >= startDate`, line-item totals match sum, cited document IDs exist in the provided retrieval allowlist, action target is permitted for the calling user).

### 5. Bound Malformed-Output Repair & Fallback
- On Stage 1 or Stage 2 failure, run at most **1–2 targeted repair retries** passing only the invalid output and compact machine-generated error paths (`field`, `expected`, `received`, `rule`).
- Never loop indefinitely or retry transport `4xx` errors here (`llm-integration` owns transport retries). If the repair budget exhausts, return an explicit typed failure (`StructuredOutputError` with failure category) or route to a safe deterministic fallback / human review.

### 6. Version & Evolve Schemas Safely
- Stamp persisted or cross-service schemas with `schemaVersion` (e.g., `"1.0.0"`).
- Prefer additive optional fields with safe defaults; for breaking renames/removals, support dual-read parsing or explicit versioned discriminated unions during rollout and test against golden fixture payloads.

## 3. Common Failure Modes
- **Assuming Constrained Decoding = Correctness**: Grammar enforcement produces valid JSON with hallucinated IDs, impossible dates, or fabricated numbers unless Stage 2 semantic validation runs.
- **No Abstain Escape Hatch**: Making every field non-null `string` forces models to invent values when the source document lacks them.
- **Silent Regex Scraping**: Extracting JSON fragments with loose regexes masks malformed outputs and corrupts downstream databases.
- **Unbounded Repair Loops**: Retrying broken schemas 10 times burns budget and latency instead of fixing an ambiguous schema.

## 4. Verification & Evidence Requirements
Before concluding structured-output work, verify with deterministic unit/contract tests:
- [ ] Valid payloads pass both Stage 1 (schema) and Stage 2 (semantic) validation
- [ ] Malformed JSON, fenced JSON, unknown extra fields, and `finishReason: "length"` truncation trigger the exact expected error/repair paths
- [ ] Semantic violations (invalid IDs, broken cross-field invariants) are rejected even when syntactic JSON Schema passes
- [ ] Repair retry cap stops cleanly after max attempts and preserves structured failure diagnostics; schema evolution tests cover prior fixture versions

## 5. Harness & Safety Boundaries
- This skill provides **advisory structured-output engineering guidance**, not a provider proxy or Harness gate.
- Validated structured output from an LLM is still **untrusted external input** until authorized by server-side domain rules; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
