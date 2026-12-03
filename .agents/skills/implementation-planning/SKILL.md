---
name: implementation-planning
description: "Break approved requirements or designs into dependency-ordered, vertically sliced implementation plans with exact file maps, interfaces, acceptance criteria, and verification steps. Use before multi-file coding. Don't use for raw ideation, clarifying requirements, or trivial single-file edits."
---

# Implementation Planning

> Primary Type: `PROCESS` | Bundle: `core` | Scope: Translating approved specs/designs into concrete, verifiable, dependency-ordered implementation plans.

## 1. Scope, Environment Alignment & Progressive Reference
- **Owns**: Read-only codebase reconnaissance, dependency-graph ordering, vertical task slicing, exact file/interface mapping, review-focus edge-case identification, verification checkpoints, and safe plan storage without clobbering active work.
- **Dual-Profile Compatibility**:
  - **Antigravity Harness V2 Repositories**: Write the active feature's plan to `plans/<feature-id>.md` with an explicit `## Planned Files` list (required by `harness scope-check`), `## Acceptance Criteria`, and `## Verification Plan`. Respect Harness feature decomposition, single-feature locking, and Maker–Checker handoff — never invent a parallel runner or bypass `harness transition`.
  - **Standalone Workspaces**: Follow the repository's existing planning convention (or a user-confirmed path such as `plans/<topic>.md` or an external issue tracker); never overwrite an existing plan that still has unchecked tasks for different work without asking.
- **Out of Scope**: Divergent ideation (`project-ideation`), writing requirements from scratch (`requirement-analysis`), designing system architecture from scratch (`system-design`), writing production code during planning, or forcing git worktrees/auto-commits.
- **On-Demand Reference**: Read [references/plan-and-task-templates.md](references/plan-and-task-templates.md) only when generating a detailed multi-task plan template, task sizing matrix, or multi-step verification checkpoint layout. Skip it for concise Harness feature plans.

## 2. Five-Step Planning Process

### Step 1 — Read-Only Reconnaissance
Before writing a plan:
1. Read the source spec/design, relevant source files, tests, build/check commands, and project rules (e.g., `AGENTS.md`, line limits, export conventions).
2. Map existing conventions and reusable canonical helpers so tasks extend the codebase cleanly rather than duplicating logic.
3. Do **not** edit production source code during planning.

### Step 2 — Map Dependencies & Exact File Structure
1. Identify the dependency DAG (foundational schemas/types/utilities first → domain logic → API/UI/CLI wiring → integration tests).
2. Lock in **exact file paths** to create or modify and each file's single responsibility. Follow existing repo conventions; if modifying an already-oversized file, include a clean extraction step in the plan.
3. Explicitly record **Global Constraints** copied verbatim from the spec/repo (e.g., version floors, zero-dependency rules, `< 200`-line caps, pure LF, licensing rules).

### Step 3 — Slice Vertically & Right-Size Tasks
- **Prefer Vertical Slices**: Deliver end-to-end testable slices (e.g., *"Create task: schema + endpoint + happy/422 tests"*) rather than horizontal layer dumps (*"all schemas, then all routes, then all tests"*).
- **Right-Size Each Task**: Target `1–5` files completable and verifiable in one focused pass. Split any task that touches `8+` files, mixes independent subsystems, or needs `"and"` to combine unrelated deliverables.
- **Avoid Transcripts & Vague Steps**: Specify exact file paths, function/interface signatures, key spec values, and concrete verification commands — never write vague placeholders (`"handle edge cases"`, `"TBD"`) and never paste full implementation bodies longer than the code itself.

### Step 4 — Pin Review-Focus Edge Cases & Verification Steps
1. Identify the **3–5 highest-risk input classes or failure modes** implied by the spec (boundary values, malformed inputs, partial failure, path/auth safety, teardown) and attach a concrete test assertion for each to its owning task.
2. Pair every task (and every 2–3 task checkpoint) with an exact runnable verification command and expected pass condition.

### Step 5 — Self-Review & Plan Handoff
Before finalizing, self-review the plan against the source spec:
- Does every requirement map to at least one task with explicit acceptance criteria?
- Are all interface names, types, and file paths consistent across tasks?
- Are dependencies ordered bottom-up with zero cycles, and do checkpoints leave the repo buildable and green?
- In Standalone mode, ask the human to review/approve before coding if scope or trade-offs remain open. In Harness mode, follow the active feature workflow (`plans/<feature-id>.md` → `harness transition implementing`).

## 3. Verification & Evidence Requirements
Confirm before leaving planning:
- [ ] Every planned file path, responsibility, and dependency order is explicit
- [ ] Every task has specific testable acceptance criteria and runnable verification commands
- [ ] High-risk edge cases / failure modes have concrete planned test coverage
- [ ] Existing incomplete plans for unrelated work were not overwritten
- [ ] Zero premature code edits, git worktree mandates, or auto-commits were introduced

## 4. Harness & Safety Boundaries
- This skill provides **advisory planning methodology**, never replacing Antigravity Harness V2 runtime governance.
- Never modify `.harness/**`, `evaluations/**`, or root `AGENTS.md`; never auto-commit plans; never self-authorize `feature_list.json` `status = "pass"`.
