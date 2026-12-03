# Implementation Planning — Templates & Task Sizing Guide

> Load Condition: Read this reference only when creating a multi-phase standalone implementation plan, decomposing a large feature into right-sized tasks, or structuring explicit verification checkpoints.

## 1. Task Sizing Guide

| Size | Typical Files | Scope | Guidance |
|------|---------------|-------|----------|
| **XS** | `1` | Single helper, rule, or config change | Fold into adjacent slice if not independently testable |
| **S** | `1–2` | One endpoint, validator rule, or component + tests | Ideal atomic unit |
| **M** | `3–5` | One cohesive vertical feature slice + tests | Ideal agent execution unit |
| **L** | `5–8` | Multi-component slice | Split if two independent failure domains exist |
| **XL** | `8+` | Oversized multi-subsystem change | **Always decompose further before coding** |

## 2. Standalone Implementation Plan Template

```markdown
# Implementation Plan: <Feature Name>
- **Source Spec / Design**: `<path/to/spec.md>`
- **Goal**: <One crisp sentence>

## Global Constraints
- <Copied verbatim from spec/repo: runtime version, zero-dep rule, line cap, LF, licensing>

## File Map & Responsibilities
- Create: `src/module/foo.mjs` — <Single clear responsibility>
- Modify: `src/module/index.mjs` — <Exact wiring change>
- Test: `tests/foo.test.mjs` — <Positive, negative, and boundary coverage>

## Review Focus (Top Failure Modes to Pin with Tests)
1. <Failure mode / adversarial input 1> -> pinned in Task 1
2. <Failure mode / boundary condition 2> -> pinned in Task 2

## Dependency-Ordered Tasks

### Task 1: <Vertical Slice Name>
- **Files**: `src/module/foo.mjs`, `tests/foo.test.mjs`
- **Interfaces**: Produces `parseInput(raw) -> Result`; consumes none
- **Acceptance Criteria**:
  - [ ] <Concrete testable behavior>
  - [ ] <Explicit error/boundary behavior>
- **Verify**: `npm test -- tests/foo.test.mjs` -> exit 0, all cases pass

### Checkpoint 1 (After Tasks 1–2)
- [ ] Full check/build and test suite exit 0
- [ ] No unintended edits outside declared file map

## Parallelization Notes
- **Sequential**: Schema/interface definitions, shared state changes, dependency chains
- **Parallelizable**: Independent vertical slices after shared contracts stabilize
```

## 3. Antigravity Harness V2 Feature Plan Template (`plans/<feature-id>.md`)

```markdown
# Plan — <feature-id>

## Goal
<Single cohesive feature outcome aligned with feature_list.json>

## Acceptance Criteria
1. <Verbatim measurable criterion matching feature_list.json>

## Planned Files
- `plans/<feature-id>.md`
- `<exact/file/path.ext>`
- `feature_list.json`

## Verification Plan
- `<build / type-check / lint / validator command>`
- `<unit / integration test command>`
- `bash init.sh`
- `bash tools/audit-harness.sh .`
- `npx harness scope-check --json`
- `npx harness verify --json`
```
