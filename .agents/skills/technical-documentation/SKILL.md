---
name: technical-documentation
description: "Author, update, and audit technical docs including READMEs, API references, runbooks, changelogs, inline why-comments, and Git-backed doc drift checks. Use when documenting code or checking stale docs. Don't use for Architecture Decision Records (ADRs), product ideation, or feature specs."
---

# Technical Documentation

> Primary Type: `PROCESS` | Bundle: `core` | Scope: Accurate, maintainable READMEs, API docs, runbooks, changelogs, inline gotchas, and Git-verified drift audits.

## 1. Scope & Activation Boundaries
- **Owns**: Authoring and updating READMEs, quick-start guides, public API/CLI documentation, operational runbooks, append-only changelogs, non-obvious inline `"why"` gotchas, prose-integrity editing, and Git-backed documentation drift verification.
- **Composes with**: Sibling `architecture-decision` (which exclusively owns architectural trade-off evaluation and ADRs per Gate A Decision A3) and `requirement-analysis` (which owns pre-implementation specs).
- **Out of Scope**: Architecture Decision Records and major trade-off decisions (`architecture-decision`), divergent product ideation (`project-ideation`), pre-coding feature specs (`requirement-analysis`), or commenting self-explanatory code.
- **On-Demand Reference**: Read [references/doc-templates-and-drift.md](references/doc-templates-and-drift.md) only when creating a new README/API doc/changelog from scratch or running a Git-history documentation drift audit across modules. Skip it for small targeted doc updates.

## 2. Core Documentation Workflow

### Step 1 — Match Project Conventions & Inspect Live Code First
1. Read the actual source files, CLI flags, `package.json`/`pyproject.toml` commands, and project rules (e.g., `AGENTS.md` line-length or formatting policies) before writing a single documentation line.
2. Never document from memory or assume a command, path, or default works without verifying it directly in the codebase.

### Step 2 — Choose the Right Documentation Surface
- **README / Quick-Start**: Purpose, prerequisites, verified setup/run/test commands, high-level layout, links to deeper guides/ADRs. Keep concise and scannable.
- **Public API / Interface Docs**: Parameter contracts, return types, thrown errors/status codes, invariants, and minimal runnable examples (prefer typed docstrings/JSDoc/OpenAPI synchronized with code).
- **Inline Comments (`"Why"`, Never `"What"`)**: Document non-obvious invariants, ordering constraints, edge-case gotchas, or links to ADRs. Never comment obvious code, never leave stale commented-out code blocks, and never leave lingering `TODO` comments for work already in scope.
- **Changelogs**: Always **append** dated release/change entries explaining *what changed and why*; never rewrite or collapse historical entries.

### Step 3 — Prose Integrity Review
When polishing or condensing technical prose:
1. Lock in load-bearing details first: exact file paths, command invocations, flags, version numbers, units, limits, error codes, caveats, and explicit `NOT_RUN` / `UNKNOWN` qualifiers.
2. Strip marketing filler, vague adjectives, and redundant introductions without dropping caveats or turning unverified observations into stronger guarantees.
3. Cross-check the edited document against actual code and commands to ensure zero broken paths or stale examples.

### Step 4 — Verify Documentation Drift Honestly
Never judge whether a doc is current based on how confident it sounds:
- Compare actual code/config against documented claims directly, and check Git history (`git log -1 --format=%H` + `git merge-base --is-ancestor`) when assessing whether code changed after the doc.
- If Git history is shallow, rebased, or divergent so ancestry cannot be established, report **`can't tell`** honestly — never report a doc as `current` without evidence.

## 3. Verification & Evidence Requirements
Before concluding documentation changes, confirm:
- [ ] Every documented command, file path, flag, and symbol exists verbatim in the repository
- [ ] Prose edits preserved all caveats, limits, and uncertainty markers without inflating guarantees
- [ ] Changelogs were appended rather than rewritten; stale commented-out code was avoided
- [ ] Repo doc hygiene rules (e.g., `< 200` lines, pure LF, valid links) pass cleanly
- [ ] Any doc whose currency could not be proven is labeled `can't tell` or `UNKNOWN`

## 4. Harness & Safety Boundaries
- This skill provides **advisory documentation methodology**, not a governance authority.
- Under Antigravity Harness V2, never mutate protected governance files (`AGENTS.md`, `ANTIGRAVITY.md`, `.harness/**`, `evaluations/**`) unless explicitly in approved feature scope, never auto-commit doc edits, and never self-authorize `feature_list.json` `status = "pass"`.
