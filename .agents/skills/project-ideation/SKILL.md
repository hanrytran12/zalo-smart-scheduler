---
name: project-ideation
description: "Explore and refine raw project ideas into feasible concepts, trade-offs, POC plans, risks, and MVP scope before coding. Use when requirements are vague or pre-design. Don't use for scoped bug fixes, direct coding tasks, or already-approved implementation plans."
---

# Project Ideation

> Primary Type: `PROCESS` | Bundle: `core` | Scope: Pre-design discovery and feasibility convergence (strictly non-implementing).

## 1. Scope & Composition
- **Owns**: Idea discovery, requirement clarification, codebase/technical recon, feasibility analysis, alternative exploration, POC spike planning, MVP scoping, risk identification, decision tracking, open-question capture, and structured non-implementing handoff.
- **Composes with**: Downstream `requirement-analysis`, `system-design`, `architecture-decision`, and `implementation-planning` once the human approves the ideation brief.
- **Out of Scope**: Writing production code, scaffolding projects, installing packages, mutating repository rules, or replacing an already-approved plan.
- **Mode Selection**:
  - **Lightweight Mode** (focused feature, single obvious direction, low uncertainty): Complete discovery, confirm constraints/non-goals, compare 2 options briefly, and emit a concise 1-page brief for approval.
  - **Comprehensive Mode** (greenfield project, ambiguous product shape, high technical/product risk, or multi-architecture choice): Run all three phases below and produce the full structured ideation handoff.
- **On-Demand Reference**: Read [references/ideation-artifact-templates.md](references/ideation-artifact-templates.md) only when running Comprehensive Mode or producing a full ideation brief, trade-off matrix, POC spike plan, risk register, or decision log. Do not load it for quick Lightweight Mode checks.

## 2. Pre-Flight: Inspect Existing Context First
Before asking the user questions:
1. If working inside an existing codebase or given prior docs/specs, inspect relevant files first so you understand current architecture, stack, constraints, and prior art.
2. Never re-ask questions the user's prompt or repository already answers, and never reopen already-settled decisions without flagging a concrete contradiction.
3. Distinguish **verified facts** (observed in files or stated by the user) from **assumptions** (inferred by you and awaiting validation).

## 3. Core Process Workflow

### Phase 1 — Understand, Clarify & Research (Divergent)
1. **Restate the Problem**: Frame the raw idea as a concise problem statement covering *who* has the problem, *what* hurts today, *why now*, and *what success looks like*.
2. **Clarify High-Leverage Unknowns**: Ask at most 3–5 targeted, specific questions whose answers materially change what would be built. Cover only unresolved gaps across:
   - Target users / primary actors and core workflow
   - Success metrics, goals, non-goals, and anti-goals (what makes this a failure even if it works technically)
   - Real constraints (team size, timeline, budget, stack, privacy/compliance, deployment environment)
   - Existing solutions or prior attempts
   - If the user asks you to propose defaults, state every default explicitly as an *Agent Proposal* they can override.
3. **Conduct Focused Technical Research**: Inspect codebase constraints, API/platform capabilities, licensing or quota limits, and integration feasibility. Report what was actually checked versus what remains `UNKNOWN`.

### Phase 2 — Explore Alternatives, Feasibility & Risks (Convergent)
1. **Generate 2–4 Genuinely Distinct Approaches**:
   - Include the **simplest viable option** (e.g., a modular monolith, static site, or single-service script) alongside higher-capability alternatives.
   - **Simplicity Bias**: Never force microservices, event buses, Kubernetes, AI/RAG pipelines, or extra frameworks unless a verified constraint requires them.
   - Challenge weak ideas honestly and respectfully; do not act as a yes-machine.
2. **Evaluate Feasibility & Trade-Offs**: Assess each option across:
   - **User value**: Painkiller vs. nice-to-have; time to first useful outcome
   - **Technical & operational feasibility**: Hardest technical unknown, maintenance burden, dependencies, cost
   - **Constraints & compatibility**: Fit with existing stack, security/privacy posture, and team skills
3. **Surface Hidden Assumptions & Risks**: Explicitly list:
   - Unvalidated bets that could invalidate the approach
   - Technical, security/privacy, adoption, and delivery risks with concrete mitigations and kill criteria
4. **Recommend One Direction + POC Plan (When Needed)**:
   - Recommend one clear direction with rationale and why the others were rejected.
   - If a high-risk technical unknown exists (e.g., browser API limit, latency target, third-party quota), propose a **time-boxed throwaway POC / spike** with a single falsifiable hypothesis, explicit pass/fail criteria, and a rule that throwaway spike code is never shipped directly without passing design approval.

### Phase 3 — Scope MVP, Track Decisions & Handoff
Produce a concise, self-contained ideation artifact containing:
1. **Problem Statement & Target Actors**
2. **Goals, Non-Goals & Explicit "Not Doing" List** (what is intentionally deferred and why)
3. **Approaches Considered & Recommended Direction** (with concrete trade-offs)
4. **Feasibility Summary & Key Assumptions to Validate** (each paired with a validation test)
5. **MVP Scope Boundary** (smallest slice that proves core value)
6. **Optional POC / Spike Plan** (only if high-risk unknowns remain)
7. **Risk Register** (risk, likelihood/impact, mitigation)
8. **Decision Log** (separating *Human Decisions* from *Agent Proposals* awaiting confirmation)
9. **Open Questions** (blocking vs. deferrable questions before implementation planning)

## 4. Non-Implementing Approval Gate
- **STOP before coding**: Do not write application source code, scaffold projects, install dependencies, or invoke implementation workflows until the human explicitly approves the recommended direction and scope.
- **Conflicting Prompts ("explore AND build immediately")**: If a user asks to both explore open trade-offs and immediately code the winner without review, surface the trade-offs, risks, and recommendation first, explicitly flag the approval conflict, and pause for human confirmation before writing production code.
- **Saving the Brief**: Ask the user where (or whether) to save the ideation brief before writing a new document file, unless they already specified a target path inside an authorized workspace.

## 5. Verification & Evidence Requirements
Before concluding an ideation session, verify that your output contains:
- [ ] A clear problem statement, target actors, and measurable success criteria
- [ ] Explicit goals, non-goals, and a concrete **"Not Doing"** list
- [ ] At least 2 genuinely distinct options evaluated honestly (including a simple baseline)
- [ ] Verified repository/technical facts separated cleanly from unvalidated assumptions
- [ ] Identified risks with mitigations, a Decision Log, and explicit Open Questions
- [ ] Clear stop at human approval with zero unauthorized code edits, installs, or commits

## 6. Harness & Safety Boundaries
- This skill provides **advisory engineering guidance**, not a runtime security control.
- **Antigravity Harness V2 Governance**: Never edit `AGENTS.md`, `ANTIGRAVITY.md`, `.harness/runtime-state.json`, `.harness/lock.json`, or `evaluations/evaluation-*`. Never self-authorize `feature_list.json` `status = "pass"` — only an independent fresh-context Evaluator via `npx harness gate` can approve a Harness feature.
- **No Unauthorized Side Effects**: Never run `git commit`, `git push`, package installations, or shell scripts automatically as part of ideation. Respect the user's active task scope and escalate unresolved conflicts to the human.
