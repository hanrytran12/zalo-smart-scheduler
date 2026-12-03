---
name: requirement-analysis
description: "Transform feature requests or approved concepts into unambiguous, testable specifications, capability maps, acceptance criteria, boundaries, and delta specs. Use before designing or coding non-trivial changes. Don't use for open-ended brainstorming, system architecture, or coding task plans."
---

# Requirement Analysis

> Primary Type: `PROCESS` | Bundle: `core` | Scope: Turning goals into verifiable specifications and delta specs before design or implementation.

## 1. Scope & Activation Boundaries
- **Owns**: Clarifying ambiguous requirements, surfacing explicit assumptions, decomposing multi-capability initiatives into acyclic capability maps, writing concrete acceptance criteria and non-functional targets, capturing `Out of Scope (Deferred)` items, and authoring delta specs for changes to shipped features.
- **Composes with**: Upstream `project-ideation` (when the concept itself is still unsettled); downstream `system-design` (technical architecture), `architecture-decision` (high-impact choices), and `implementation-planning` (file-level task slicing).
- **Out of Scope**: Divergent product brainstorming (`project-ideation`), internal module/data architecture (`system-design`), file-by-file task planning (`implementation-planning`), or writing production code.
- **On-Demand Reference**: Read [references/spec-and-delta-templates.md](references/spec-and-delta-templates.md) only when authoring a full multi-section specification, a multi-module capability map, or a follow-up delta spec for a shipped system. Skip it for small focused acceptance-criteria clarifications.

## 2. Core Specification Workflow

### Step 1 — Scope & Multi-Capability Check
Most requests represent a single cohesive capability — skip directly to Step 2. Decompose into a **Capability Map** first only when a single request bundles multiple independently testable capabilities with separate consumers/data or independent releaseability:
- Assign stable kebab-case module IDs (`identity`, `billing`, `notifications`), explicit one-way dependencies (zero cycles — cyclic modules belong together), and a bottom-up build order.
- Confirm module boundaries with the human before drafting individual module specs.

### Step 2 — Inspect Context & Surface Assumptions First
1. Inspect existing repository docs, specs, schemas, and project conventions first; if the project already uses an established spec format or tracker, preserve its conventions instead of creating duplicate files.
2. List every inferred assumption explicitly (`ASSUMPTIONS`) and ask the human to correct them before finalizing the spec — silent assumptions are the primary source of rework.
3. Ask targeted questions only for high-impact unknowns that change observable behavior, data contracts, security/privacy, or operational limits.

### Step 3 — Translate Vague Wishes into Testable Criteria
Rewrite subjective requirements into falsifiable acceptance conditions:
- *"Make the dashboard faster"* → *"Initial data load < 500ms at p95 for 1,000 rows; LCP < 2.5s; zero layout shift > 0.1."*
- *"Support exports"* → *"Export filtered rows to RFC 4180 CSV with UTF-8 encoding, rejecting requests over 50,000 rows with HTTP 400."*

### Step 4 — Author the Specification (or Delta Spec)
Cover six core areas proportionally to scope (2–10 lines for small features; full template for major ones):
1. **Objective & Actors**: What problem is solved, who uses it, and version label (`V1`).
2. **Functional & Non-Functional Requirements**: Inputs, outputs, state transitions, error contracts, performance/security/accessibility/compatibility constraints.
3. **Success & Acceptance Criteria**: Specific, objectively testable pass/fail conditions.
4. **Boundaries (Always / Ask First / Never)**: Explicit guardrails (e.g., *Always* validate boundary inputs; *Ask first* before schema migrations or adding dependencies; *Never* log secrets or weaken failing tests).
5. **Out of Scope (Deferred)**: Explicitly record cut ideas and why they are deferred so mid-build scope creep stays bounded.
6. **Open Questions**: Unresolved human decisions blocking downstream design or planning.

### Step 5 — Delta Specs for Shipped Features
When evolving an already-shipped feature (e.g., changing storage engines, promoting a deferred V2 item):
- Write a focused **Delta Spec** covering *Objective*, *Current Behavior*, *New Behavior*, *Success Criteria (including invariants that must NOT regress)*, and *Boundary Deltas* — rather than rewriting the shipped baseline before delivery.
- Fold shipped deltas back into the baseline spec after implementation completes.

## 3. Completion & Human Confirmation Gate
- Present a concise summary of requirements, explicit assumptions, `Out of Scope` items, and unresolved `Open Questions`.
- Obtain human confirmation on ambiguous requirements, scope boundaries, or multi-module capability maps before proceeding to `system-design`, `implementation-planning`, or coding.
- Do not modify application code or introduce unnecessary approval loops when requirements are already unambiguous and user-approved.

## 4. Verification & Evidence Requirements
Before concluding requirement analysis, verify:
- [ ] Every requirement is traceable to an explicit user need or verified repo constraint
- [ ] Assumptions are listed explicitly and distinguished from verified facts
- [ ] Every acceptance criterion is objectively testable (no vague `"works well"` or `"fast"`)
- [ ] `Out of Scope (Deferred)` captures excluded items rather than silently dropping or absorbing them
- [ ] Multi-capability requests have an acyclic capability map; changes to shipped specs use a delta spec

## 5. Harness & Safety Boundaries
- This skill provides **advisory requirements-engineering guidance**, not a Harness runtime controller.
- Never replace Antigravity Harness V2 feature lifecycles (`feature_list.json`, `plans/<feature-id>.md`), never mutate `AGENTS.md` or `.harness/**`, and never self-authorize `status = "pass"` or auto-commit spec files without authorization.
