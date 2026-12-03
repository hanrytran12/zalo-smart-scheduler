# Architecture Decision Reference — ADR Template, Trade-Off Matrix & Superseding Guide

> Load Condition: Read this reference only when creating a new ADR document, filling out a structured reversibility/option matrix, or superseding an existing ADR.

## 1. Standard ADR Template (`docs/decisions/ADR-NNN-<kebab-topic>.md`)
*(Use only when the repository has no pre-existing ADR convention.)*

```markdown
# ADR-NNN: <Short Imperative Decision Title>

- **Status**: Proposed | Accepted | Superseded by ADR-XXX | Deprecated
- **Date**: YYYY-MM-DD
- **Decision Drivers**: <Top 3–5 concrete constraints: scale, latency, license, security, ops cost>
- **Reversibility**: Low (One-Way Door) | Medium (Migration Required) | High (Two-Way Door)

## Context
<Concise factual description of the technical problem, current system state, and competing forces. Mark unverified inputs as ASSUMPTION.>

## Decision
<Clear active-voice statement of the selected option and scope.>

## Alternatives Considered

| Option | Key Strengths | Key Drawbacks / Risks | Reversibility | Verdict |
|--------|---------------|-----------------------|---------------|---------|
| Baseline (Keep Current / Simplest) | <Strength> | <Limitation> | High | Rejected: <reason> |
| Option A (Selected) | <Strength> | <Trade-off accepted> | Medium | **Selected** |
| Option B | <Strength> | <Deal-breaker> | Low | Rejected: <reason> |

## Consequences
### Positive
- <Verified or expected concrete benefit>

### Negative & Trade-Offs Accepted
- <Honest cost, operational burden, lock-in, or limitation>

### Risks & Mitigations
- <Risk> -> <Concrete mitigation>

## Revisit Triggers
- Re-evaluate this decision if: <measurable threshold, platform shift, or constraint change>.
```

## 2. Superseding an Existing ADR (Immutable History Protocol)
1. **Create the New ADR** with the next sequential ID (`ADR-007`), setting:
   - `Status: Proposed` (until approved -> `Accepted`)
   - `Supersedes: ADR-002` in metadata and explaining in `Context` what changed since `ADR-002` was accepted.
2. **Update ONLY the Status Line of the Old ADR (`ADR-002`)**:
   - Change `Status: Accepted` -> `Status: Superseded by ADR-007 (YYYY-MM-DD)`.
   - **Do NOT delete** `ADR-002` or rewrite its original context/consequences; future engineers and agents need the historical rationale to understand legacy code.
3. **Update References**: Link `ADR-007` in any index file (e.g., `docs/decisions/README.md`) if one exists.
