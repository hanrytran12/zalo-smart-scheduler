# Project Ideation — Comprehensive Artifact Templates

> Load Condition: Read this reference only when executing **Comprehensive Mode** or producing a full ideation brief, alternative trade-off matrix, POC spike plan, risk register, or decision log.

## 1. Comprehensive Ideation Brief Template

```markdown
# Ideation Brief: <Project / Feature Name>

## 1. Problem Statement & Target Actors
- **Target Users / Actors**: <Specific roles and workflows>
- **Core Problem**: <Concrete pain point and why solving it matters now>
- **Success Criteria**: <Measurable outcomes indicating the MVP succeeded>

## 2. Goals, Non-Goals & Not Doing
- **Goals (In Scope for MVP)**:
  - <Goal 1>
  - <Goal 2>
- **Non-Goals / Anti-Goals**:
  - <What would make this a failure even if it works technically>
- **Explicitly Not Doing (Deferred & Why)**:
  - <Deferred capability 1> — <Concrete reason>
  - <Deferred capability 2> — <Concrete reason>

## 3. Verified Context vs. Assumptions
- **Verified Facts**: <Observed codebase/platform constraints with file paths or doc sources>
- **Unvalidated Assumptions**:
  - [ ] <Assumption 1> — *Validation method*: <interview / spike / measurement>
  - [ ] <Assumption 2> — *Validation method*: <interview / spike / measurement>

## 4. Approaches Considered & Trade-Off Matrix
| Option | Architecture / Shape | Pros | Cons / Risks | Est. Complexity |
|--------|----------------------|------|--------------|-----------------|
| A (Simple Baseline) | <e.g., Modular monolith> | <Fast delivery, low ops> | <Scaling boundary> | Low |
| B (Alternative) | <Distinct architecture> | <Capability gain> | <Higher cost/coupling> | Medium |
| C (Rejected) | <Why ruled out> | <Benefit> | <Deal-breaker constraint> | High |

- **Recommended Direction**: Option `<A/B>` — <2–4 sentences grounded in user constraints>.

## 5. Feasibility Summary
- **Technical Feasibility**: <Known capabilities vs. hardest technical unknown>
- **Operational / Cost Feasibility**: <Hosting, runtime quotas, maintenance owner>
- **Security / Privacy Feasibility**: <Data sensitivity, permissions, auth boundary>

## 6. MVP Scope Boundary
- **Must-Have Slice**: <Minimal end-to-end flow proving the primary value hypothesis>
- **Explicit Exclusions**: <Features cut from MVP to keep delivery tight>
- **Handoff Target**: Ready for `<requirement-analysis / system-design / implementation-planning>` upon human approval.

## 7. Open Questions
- **Blocking (Must answer before planning)**:
  1. <Question + how the answer changes architecture or scope>
- **Deferrable (Can settle during implementation)**:
  1. <Question + proposed default>
```

## 2. POC / Throwaway Spike Plan Template (Use Only for High-Risk Unknowns)

```markdown
## POC / Spike Plan: <Unknown Being Tested>
- **Hypothesis**: We believe `<technical capability>` can achieve `<threshold>` under `<constraint>`.
- **Time Box**: `<e.g., 2–4 hours>` (strictly throwaway; minimal tests; zero production coupling).
- **Success Criteria**: <Objective measurable result confirming feasibility>.
- **Kill / Pivot Criteria**: <Result that rules out this approach and triggers Option B>.
- **Disposal Rule**: Discard spike code after recording findings; production implementation returns to formal design and planning approval.
```

## 3. Risk Register Template

| ID | Risk | Category | Likelihood | Impact | Mitigation / Contingency |
|----|------|----------|------------|--------|--------------------------|
| R1 | <Specific failure scenario> | Technical / Product / Security / Ops | Low / Med / High | Low / Med / High | <Concrete preventive action or fallback> |

## 4. Decision Log Template

| ID | Decision | Owner (`Human` vs `Agent Proposal`) | Status (`Confirmed` / `Pending`) | Rationale & Reversibility |
|----|----------|-------------------------------------|----------------------------------|---------------------------|
| D1 | <Choice made> | `Human` / `Agent Proposal` | `Confirmed` / `Pending` | <Why chosen; easy/hard to reverse> |

## 5. Lightweight Mode Compact Output (Alternative for Small Changes)
When running Lightweight Mode, skip Sections 1–4 above and deliver one concise summary covering:
1. **Restated Goal & Actors** (2–3 lines)
2. **Options Compared** (Simple baseline vs. 1 alternative + recommended pick)
3. **Key Constraints, Assumptions & Not Doing** (bullet list)
4. **Approval Prompt** (explicitly asking the user to approve before any coding or planning starts)
