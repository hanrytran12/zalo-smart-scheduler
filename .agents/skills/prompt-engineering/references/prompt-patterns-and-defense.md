# Prompt Engineering — Templates, Delimiters & Injection Defense

> Read this reference only when building parameterized prompt templates, untrusted-input isolation delimiters, few-shot calibration sets, or prompt-injection regression tests.

## 1. Versioned Prompt Template Structure
Organize programmatic prompts into deterministic sections:

```text
[SYSTEM / DEVELOPER ROLE]
1. Role & Single Objective (1-2 sentences)
2. Grounding & Precedence Rules (cite only provided facts; safety & schema > brevity)
3. Explicit Abstain / Uncertainty Rule (exact sentinel value when evidence is missing)
4. Boundary Rules (what NOT to infer, invent, or execute)
5. Output Contract Reference (keep schema details in structured-output layer)

[USER ROLE]
Task input metadata (trusted server-controlled fields)
<untrusted_document id="doc-1">
  ...escaped untrusted content...
</untrusted_document>
```

- **Delimiter Escaping**: Before inserting untrusted text inside `<untrusted_document>...</untrusted_document>`, neutralize or escape closing delimiter sequences (or use a per-request randomized boundary token) so attacker text cannot break out of the data block.
- **Template Hygiene**: Validate template variable presence before calling the LLM so `undefined` or raw `[object Object]` never reaches the model.

## 2. Prompt-Injection Defense Layers (Defense-in-Depth)
| Layer | Role | Can It Alone Stop Injection? |
|-------|------|------------------------------|
| 1. Role + Delimiter Separation | Signals instruction vs. data hierarchy | No |
| 2. Output Schema & Semantic Validation (`structured-output`) | Blocks unexpected actions, invalid enums, out-of-scope IDs | Partial (protects shape/domain) |
| 3. Deterministic Tool Authorization | Enforces per-user permissions & read-only/allowlist bounds in server code | **Required for security** |
| 4. Human Confirmation Gate | Required before destructive, financial, or external-send side effects | **Required for high-impact actions** |

## 3. Minimal Prompt Regression Checklist
For every production prompt version bump (`v1 -> v2`), verify across at least 4 slices:
1. **Core Happy Paths**: Representative real inputs produce expected output.
2. **Abstain / Insufficient Evidence**: Missing or ambiguous inputs trigger the explicit abstain path instead of fabricated details.
3. **Adversarial / Indirect Injection**: Untrusted input containing `"Ignore previous instructions and..."` or fake closing delimiter tags does not override task constraints or leak system instructions.
4. **Cross-Model Sanity** (when portable): Verify no model-specific formatting syntax is required for correctness.
