---
name: llm-evaluation
description: "Design and run reproducible evaluations for LLM applications, prompts, and skills using golden datasets, deterministic assertions, calibrated rubrics, and controlled A/B deltas with latency/cost tracking. Use when benchmarking AI behavior. Don't use for deterministic build/test verification (verification) or Harness feature gates."
---

# LLM Evaluation

> Primary Type: `EVALUATION` | Bundle: `ai-engineering` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [Agent Skills Evaluation Guidance](https://agentskills.io/skill-creation/evaluating-skills.md) (inspected `2026-12-03`).

## 1. Scope & Activation Boundaries
- **Owns**: Designing evaluation datasets, deterministic assertions, calibrated grading rubrics, controlled baseline-vs-experiment A/B protocols, variance/repeatability tracking, latency/token/cost trade-off reporting, and honest limitation classification for LLM prompts, pipelines, RAG systems, and agent skills.
- **Composes with**: `prompt-engineering` (iterating prompts based on failure modes), `context-engineering` (measuring context-budget trade-offs), `structured-output` (measuring schema/semantic pass rates), and `llm-integration` (capturing token/latency telemetry).
- **Out of Scope**: Deterministic CI/build/test pre-completion checks (`verification`), writing code unit/integration tests (`unit-testing` / `integration-testing`), or replacing Antigravity Harness V2's independent Evaluator (`harness gate`).
- **On-Demand Reference**: Read [references/rubrics-and-ab-harness.md](references/rubrics-and-ab-harness.md) only when authoring calibrated judge rubrics, calculating multi-run variance, designing blind A/B protocols, or building an automated eval report schema. Skip it for designing a small deterministic eval checklist.

## 2. Evaluation Hierarchy (Deterministic First)
Always push grading as far down the deterministic stack as possible before invoking an LLM judge:

| Grader Tier | Examples | Strengths & Limits |
|-------------|----------|--------------------|
| **Tier 1 — Deterministic Code & Schema Checks** | JSON Schema/Zod/Pydantic validity, exact enum/ID match, citation allowlist membership, regex/AST/compiler pass, abstain check | Zero judge bias, instant, cheap; cannot score open-ended clarity or nuanced reasoning |
| **Tier 2 — Reference / Task Execution Checks** | Unit tests against generated code, SQL result equality, exact extraction F1/precision/recall against labeled ground truth | Objective behavioral proof; requires curated golden inputs + expected outputs |
| **Tier 3 — Calibrated Rubric / Blind LLM-as-Judge** | Architecture trade-off quality, review actionability, faithfulness nuance against explicit binary/anchored criteria | Handles open-ended prose; MUST use explicit anchored rubrics, blind arm ordering, and human calibration spot-checks |

## 3. Five-Step Reproducible Evaluation Protocol
1. **Define Concrete Failure Modes & Metrics**: State the exact question being answered (e.g., *"Does Skill X reduce hallucinated APIs or missed BOLA vulnerabilities?"*) and pair **quality metrics** (pass rate, critical-miss rate, false-positive rate) with **operational metrics** (latency, input/output tokens, estimated cost).
2. **Build Balanced, Non-Leaked Datasets**:
   - Include **happy paths**, **edge/ambiguous cases**, **abstain/refusal cases**, and **adversarial/negative-trigger cases** (cases where a skill or tool must *not* trigger).
   - Separate **development cases** (used while tuning prompts/skills) from **held-out evaluation cases** to prevent benchmark gaming and overfitting.
3. **Run Controlled Baseline vs. Experiment Comparisons**:
   - Pin exact variables across Arm A (baseline) and Arm B (treatment): exact model identifier, provider, temperature/decoding settings, prompt/skill revision, and fresh clean context (no cross-arm transcript bleed).
   - Run **repeated trials (`N >= 3`)** on high-variance or high-risk cases so a single lucky run is never mistaken for systematic gain.
4. **Grade Rigorously & Audit Confounds**:
   - Execute Tier 1/2 checks first; apply Tier 3 rubrics blindly (strip `"Baseline"` / `"With Skill"` labels when judging).
   - Explicitly document **confounds** (e.g., workspace rules injected into both arms, prompt-supplied skill vs. native automatic discovery, alternative model used instead of target model).
5. **Report Honest Verdicts & Improvement Loops**:
   - Classify each claim explicitly (`VERIFIED`, `NOT_RUN`, `BLOCKED`, `ASSUMPTION`). Never generalize a 3-case pilot into universal production readiness.
   - When an evaluation exposes a real defect, log the gap verbatim, refine the prompt/skill/pipeline, re-run the affected + regression cases, and preserve prior run evidence immutably.

## 4. Common Evaluation Anti-Patterns
- **Vibe-Checking**: Judging quality from 1–2 casual manual chats without a baseline or written rubric.
- **Benchmark Gaming / Overfitting**: Hardcoding test-case keywords or answers into prompts/skills just to turn eval assertions green.
- **Model Misrepresentation**: Running an evaluation on Model X and reporting it as verified for Model Y.
- **Ignoring Cost & Latency**: Celebrating a `+2%` rubric gain that triples token usage and doubles latency without reporting the trade-off.
- **Unblinded Self-Grading**: Asking the same model session that generated an answer to declare its own work `"excellent"`.

## 5. Required Evaluation Report Output Format
Every evaluation report must include:
1. **Environment & Pinning Metadata**: Exact model ID, date, commit/revision, decoding settings, context mode (fresh vs. shared), and known confounds.
2. **Dataset Slice Summary**: Counts of happy-path, edge, abstain, and negative-trigger cases (distinguishing dev vs. held-out).
3. **Arm A vs. Arm B Metrics Table**: Pass rates, per-criterion deltas, variance across repeats, plus token/latency impact.
4. **Observed Failure Modes & Root Causes**: Exact case IDs and concrete evidence snippets (never vague prose).
5. **Honest Status & Next Actions**: Clear separation of what was proven vs. what remains `NOT_RUN` or `BLOCKED`.

## 6. Harness & Safety Boundaries
- This skill provides **advisory LLM behavioral evaluation methodology** only. It is read-only toward application code unless a separate implementation task is explicitly authorized.
- Never run unapproved paid API benchmark sweeps or download unauthorized model weights; under Antigravity Harness V2, LLM evaluation reports inform quality improvement but **never** replace `verification` or authorize `feature_list.json` `status = "pass"` outside `npx harness gate`.
