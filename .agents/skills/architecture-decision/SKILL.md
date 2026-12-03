---
name: architecture-decision
description: "Evaluate high-impact or hard-to-reverse technical choices through structured trade-off analysis, reversibility assessment, and immutable Architecture Decision Records (ADRs). Use when selecting major patterns, stores, or protocols. Don't use for READMEs/API docs, full system blueprints, or trivial edits."
---

# Architecture Decision & ADR Management

> Primary Type: `PROCESS` | Bundle: `core` | Scope: Structured trade-off evaluation and immutable Architecture Decision Records (ADRs).

## 1. Scope & Activation Boundaries
- **Owns**: Evaluating consequential or expensive-to-reverse technical decisions, comparing concrete alternatives with pros/cons/reversibility/risks, authoring immutable ADRs matching repository conventions, and managing the ADR lifecycle (`Proposed` → `Accepted` → `Superseded` / `Deprecated`).
- **When to Write an ADR**: Selecting a primary database, auth strategy, API paradigm (REST vs. GraphQL vs. RPC), major framework/runtime dependency, multi-service boundary, security model, or any choice that would be costly to undo later.
- **Composes with**: Upstream `technical-research` (evidence on candidates) and `system-design` (overall system blueprint); sibling `technical-documentation` (READMEs, API docs, runbooks, drift checks).
- **Out of Scope**: General user/API/README documentation (`technical-documentation`), broad end-to-end architecture blueprints (`system-design`), exploratory product ideation (`project-ideation`), or trivial easily reversible local refactors.
- **On-Demand Reference**: Read [references/adr-template-and-lifecycle.md](references/adr-template-and-lifecycle.md) only when creating a new ADR file from scratch, running a formal reversibility/trade-off matrix, or superseding an existing ADR. Skip it for quick decision consultations.

## 2. Match Existing Repository Conventions First
Before creating any ADR file, inspect the repository for established ADR conventions (existing `docs/adr/`, `docs/decisions/`, `architecture/decisions/`, `.adr-dir`, MADR files, or project rules):
1. **Preserve Existing Location & Format**: Match directory, file extension, and heading structure verbatim.
2. **Continue Numbering**: Increment from the highest existing ADR number (`ADR-004` → `ADR-005`); never restart at `001` or create a competing parallel directory.
3. **Surface Conflicts**: If the repository has conflicting ADR locations or schemes, flag the conflict and ask the human rather than inventing a third scheme.
4. **Default Fallback**: Only when no existing convention exists, store ADRs under `docs/decisions/ADR-NNN-<kebab-topic>.md`.

## 3. Decision & ADR Authoring Workflow

### Step 1 — Frame the Decision & Forces
Capture the exact problem, technical/business/operational constraints, and what forces pull in competing directions. Distinguish verified constraints from assumptions.

### Step 2 — Evaluate Real Alternatives & Reversibility
Compare `2–4` genuine options (including *"do nothing / keep current approach"* as the baseline):
- State concrete **Pros**, **Cons**, **Operational/Migration Cost**, and **Reason Rejected** for every non-selected option.
- Assess **Reversibility**: Classify the decision as *Two-Way Door* (cheap to reverse via adapter/flag) vs. *One-Way / Expensive Door* (data migration, public contract lock-in, security boundary) and define **Revisit Triggers** (conditions under which the team should reconsider).

### Step 3 — State the Decision & Honest Consequences
Write the chosen decision in crisp active voice, followed by **both** positive and negative consequences (trade-offs accepted, new maintenance obligations, team skill requirements, risks, and mitigations). Never write a promotional ADR that hides downsides.

### Step 4 — Enforce Immutable ADR Lifecycle
- Lifecycle states: `Proposed` → `Accepted` → `Superseded by ADR-NNN` or `Deprecated`.
- **Never Delete or Rewrite Historical ADRs**: Past ADRs preserve why earlier code was written that way. When reversing or revising an accepted decision, author a **new** ADR referencing the old one and update only the old ADR's `Status:` line (`Superseded by ADR-NNN`).
- **Prose Integrity**: Preserve exact numbers, version pins, constraints, trade-offs, and qualifiers without inflating guarantees.

## 4. Human Authorization Gate
- Mark newly drafted ADRs `Status: Proposed` until the human or designated engineering owner explicitly accepts them (do not unilaterally mark major architecture choices `Accepted` without confirmation).

## 5. Verification & Evidence Requirements
Before finalizing an ADR, verify:
- [ ] Existing repo ADR location, numbering, and format were checked and preserved
- [ ] At least 2 concrete alternatives (including baseline/status quo) were evaluated honestly
- [ ] Reversibility, negative consequences, and explicit revisit triggers are documented
- [ ] Verified constraints are separated from assumptions (no fabricated benchmarks or guarantees)
- [ ] Superseded ADRs remain intact with cross-linked status updates (never deleted)

## 6. Harness & Safety Boundaries
- This skill provides **advisory architecture-decision methodology**, not a runtime governance controller.
- Under Antigravity Harness V2, keep new ADR files within approved feature scope, never mutate `AGENTS.md` or `.harness/**`, never auto-commit ADRs, and never self-authorize `feature_list.json` `status = "pass"`.
