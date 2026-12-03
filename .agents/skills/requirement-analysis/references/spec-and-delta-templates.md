# Requirement Analysis — Spec, Capability Map & Delta Spec Templates

> Load Condition: Read this reference only when authoring a full multi-section specification, decomposing a multi-capability request into a capability map, or writing a delta spec for a shipped system.

## 1. Capability Map Template (Multi-Capability Initiatives Only)

```markdown
# Capability Map: <Initiative Name>

| Module ID | Responsibility | Depends On | Notes / Boundary Contract |
|-----------|----------------|------------|---------------------------|
| `identity` | Accounts, auth sessions | — | Exposes verified principal contract |
| `billing` | Plans, invoices, payments | `identity` | Consumes principal ID only |
| `notifications` | Email/webhook delivery | `identity` | Async fan-out; no billing state |

- **Dependency Direction**: Strictly acyclic (`identity -> billing, notifications`).
- **Build Order**: `identity` -> (`billing`, `notifications`).
- **Human Gate**: Confirm module IDs and dependency direction before writing per-module specs.
```

## 2. Full Specification Template

```markdown
# Spec: <Feature or Project Name> — V1

## 1. Objective & Actors
- **Actors**: <Primary users, services, or operators>
- **Goal**: <Concrete problem solved and expected user outcome>

## 2. Verified Context & Explicit Assumptions
- **Verified Repo / System Facts**: <Observed paths, stack versions, existing constraints>
- **Assumptions (Confirm or Correct)**:
  1. <Assumption 1>
  2. <Assumption 2>

## 3. Functional Requirements
1. <REQ-1: Observable behavior, inputs, outputs, and edge/error handling>
2. <REQ-2: Observable behavior and state transitions>

## 4. Non-Functional Requirements & Constraints
- **Performance / Scale**: <Explicit latency, throughput, or payload bounds>
- **Security / Privacy**: <Authz rules, input validation, data sensitivity>
- **Compatibility**: <OS, browser, runtime, or API backward-compatibility targets>

## 5. Boundaries
- **Always**: <Standing requirements such as boundary validation and regression tests>
- **Ask First**: <Schema migrations, new dependencies, breaking API or CI changes>
- **Never**: <Secrets in VCS/logs, weakening failing tests, unapproved scope expansion>

## 6. Acceptance Criteria (Testable)
- [ ] Given <precondition>, when <action>, then <verifiable result>
- [ ] Given <invalid/edge input>, when <action>, then <explicit error/status>

## 7. Out of Scope (Deferred)
- <Item 1> — <Why deferred to a later version>

## 8. Open Questions
- [ ] <Blocking question + how the answer changes scope or behavior>
```

## 3. Delta Spec Template (Changes to Shipped Systems)

```markdown
# Spec Delta: <Change Name>
Status: proposed | approved | implemented
Baseline Spec: <path/to/SPEC.md>

## Objective
<Which new requirement or deferred item this change delivers and why.>

## Current Behavior
<Exact current behavior with links to baseline spec sections or source paths.>

## New Behavior
<Exact post-change behavior, data/API changes, and migration expectations.>

## Success Criteria & Non-Regression Invariants
- [ ] <New testable condition>
- [ ] <Existing behavior that MUST remain unchanged>

## Boundary Deltas
<Only additions or exceptions relative to the baseline spec; everything else inherits.>
```
