# Structured Output — Validation, Repair Loops & Schema Evolution

> Read this reference only when implementing malformed-output repair loops, cross-provider constrained-decoding fallbacks, semantic validators, or versioned schema migrations.

## 1. Capability-Tier Fallback Matrix

| Tier | Mechanism | Guarantees | Required Post-Checks |
|------|-----------|------------|----------------------|
| **Tier 1** | Native grammar / JSON Schema response format | Valid JSON matching supported schema subset | Check `finishReason`, run Stage 1 (strict local validator) + Stage 2 (semantic/grounding) |
| **Tier 2** | Tool / function-call schema binding | Structured arguments object | Check tool name matches allowlist, run Stage 1 + Stage 2 |
| **Tier 3** | Prompt-guided JSON | None | Check `finishReason`, deterministic fence/envelope extract, `JSON.parse`, Stage 1 + Stage 2 + bounded repair |

## 2. Deterministic Extraction & Repair State Machine
```text
rawResponse
  -> check finishReason ("length" => TruncationError; "content_filter" => RefusalError)
  -> extract single JSON document (strip outer fenced block if present; fail if multiple root values)
  -> JSON.parse -> if SyntaxError => RepairableError(stage="parse")
  -> Stage 1 schema validate (Zod / Pydantic v2 / Ajv) -> if errors => RepairableError(stage="schema", issues)
  -> Stage 2 semantic validate (allowlists, sums, ordering, grounding) -> if errors => RepairableError(stage="semantic", issues)
  -> return TypedResult
```

- **Repair Prompt Contract**: Pass the original compact schema contract + the exact failed candidate + a concise bullet list of validator issues (`path`, `code`, `message`). Cap repair attempts at `maxRepairs = 2` (hard max `3`).
- **Telemetry**: Track `firstPassSuccessRate`, `repairedSuccessRate`, `truncationRate`, `semanticRejectRate`, and `terminalFailureRate` — high repair rates signal a flawed schema or prompt, not a reason to raise the retry cap.

## 3. Semantic Validator Patterns
- **RAG Grounding**: Reject any `citations[].sourceId` not present in the exact chunk IDs supplied in that request.
- **Extraction Abstention**: Require `{ "value": T | null, "evidenceQuote": string | null, "status": "extracted" | "missing" }` and assert that `"extracted"` has a non-null value while `"missing"` has `value === null`.
- **Tool Calling**: Validate target IDs, numeric bounds, and caller RBAC/ownership in application code **before** executing the tool — never execute an action solely because its JSON matches the tool schema.

## 4. Schema Evolution Checklist
1. Store canonical schemas alongside versioned golden fixture files (`v1.json`, `v2.json`).
2. Add new fields as optional with explicit defaults first; migrate consumers before deprecating old fields.
3. For breaking changes, introduce a new `schemaVersion` discriminant and maintain a pure upcaster function (`v1 -> v2`) tested on stored historical outputs.
