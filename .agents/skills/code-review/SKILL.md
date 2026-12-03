---
name: code-review
description: "Conduct read-only, evidence-backed multi-axis code reviews covering correctness, edge cases, architecture, security, performance, and test adequacy. Use when reviewing diffs, PRs, or modules. Don't use for greenfield coding, applying edits, or issuing Harness gate verdicts."
---

# Code Review

> Primary Type: `EVALUATION` | Bundle: `core` | Boundary: Strictly read-only engineering review (never modifies code or issues Harness gate verdicts).

## 1. Scope, Read-Only Boundary & Progressive Reference
- **Owns**: Multi-axis code review across correctness, edge cases, readability/simplicity, architecture, security awareness, performance/resource hygiene, test adequacy, and verification-evidence audit.
- **Strictly Read-Only**: During a code review, **never edit** application files, test files, configuration, or lockfiles, **never weaken** test assertions, and **never silently delete** dead code. Report findings with exact file paths, line ranges, root causes, and concrete remedies for the author or human to apply.
- **Out of Scope**: Greenfield implementation, fixing code on the author's behalf, deep cross-file vulnerability auditing (`security-review`), substituting for an independent Antigravity Harness Evaluator, or running `npx harness gate`.
- **On-Demand Reference**: Read [references/review-checklist-and-remedies.md](references/review-checklist-and-remedies.md) only when reviewing large multi-file diffs, architectural refactors, dependency/lockfile upgrades, or generating a full multi-axis checklist report. Skip it for small focused diffs.

## 2. Five-Step Review Workflow
1. **Understand Intent & Scope**: Identify what requirement, bug, or plan the change addresses, what behavior should change, and what falls outside scope.
2. **Audit Tests First (Read-Only)**:
   - Verify whether tests cover real behavior, boundary/null/empty/error paths, and regressions — not brittle implementation details.
   - Analytically trace newly added conditions (`&&`/`||`, negations, boundary `<`/`<=`, error branches) to check whether an existing test would actually fail if each branch regressed. Never mutate source files during a read-only review to test mutations; name the missing test case explicitly instead.
3. **Inspect Implementation Across Five Axes**:
   - **Correctness & Edge Cases**: Spec compliance, boundary values, null/empty inputs, error/rollback paths, race conditions, partial failure handling, and resource cleanup.
   - **Readability & Simplicity**: Clear naming, straightforward control flow, absence of dead code or bolted-on conditionals, and proportional complexity. Refactors must reduce concept count rather than merely relocate complexity.
   - **Architecture & Modular Boundaries**: Alignment with existing patterns, clean module boundaries, acyclic dependencies, canonical helper reuse (avoiding bespoke near-duplicates), explicit type boundaries (questioning gratuitous casts or silent fallbacks), and healthy file/diff sizing.
   - **Security & Safety Awareness**: Boundary validation of untrusted input, auth/authz enforcement, parameterized queries, output encoding, path-traversal/symlink defenses, secrets kept out of code/logs, and dependency/lockfile discipline.
   - **Performance & Resource Hygiene**: N+1 queries, unbounded loops or unpaginated list endpoints, blocking synchronous I/O in async paths, and unclosed handles/clients.
4. **Verify False Positives & Separate Baselines**:
   - Before reporting any finding, trace callers, upstream guards, type invariants, and tests. Drop findings ruled out by verified context.
   - Label **pre-existing base defects** separately from **regressions introduced by this change**.
   - **Zero findings is a valid outcome** — never invent low-value nits just to look thorough.
   - Separate **verified defects** (directly observed in code/diff or executed test output) from **unverified assumptions** or open questions.
5. **Audit the Verification Story**:
   - Reject vague self-reported claims (`"all tests probably pass"`, `"looks clean"`, `"LGTM"`). Require concrete executed command output, exact test names, and verified file/line references before recommending approval.
   - If you run read-only verification commands yourself, confirm the workspace ref/status (`git rev-parse HEAD` and `git status --short`) first so uncommitted edits do not contaminate review evidence, and cite the observed ref/state honestly.

## 3. Severity Taxonomy & Finding Structure
Lead with the highest-leverage issues first (correctness and security before structural regressions before minor nits). Never bury a critical defect inside stylistic comments.

| Severity | Label | Meaning |
|----------|-------|---------|
| Blocking | **Critical** | Security vulnerability, data loss, auth bypass, or broken core functionality |
| Blocking | **Required** | Functional bug, missing regression test for risky logic, architectural regression, or unverified claims blocking safe merge |
| Non-Blocking | **Suggestion** | Concrete simplification, structural improvement, or maintainability upgrade worth considering |
| Non-Blocking | **Nit** | Minor style/clarity polish; optional for the author |
| Informational | **FYI** | Context or follow-up note requiring no change in this diff |

Every **Critical** or **Required** finding MUST include:
1. **Severity & Axis** (e.g., `Blocking / Critical — Security`)
2. **Exact Location** (`path/to/file:L42-L58`)
3. **Verified Root Cause** (concrete behavior/trace, not guesswork)
4. **Concrete Remedy** (specific fix or named structural move, plus the missing test case when applicable)

## 4. Approval & Honesty Standards
- **Approve when the change improves code health** and satisfies correctness, security, and verification standards — do not block solely because you would style it differently.
- **No Rubber-Stamping**: Never approve on unverified assurances or without reading the diff.
- **Direct, Constructive Honesty**: State real bugs plainly and quantify impact where possible; critique code, never people.
- **Dead Code Reporting**: List newly orphaned symbols with file paths and ask whether they should be removed; never delete them silently during review.

## 5. Required Review Report Format
Structure review output clearly:
1. **Review Scope & Status**: Reviewed files/diff, observed ref/cleanliness, and verification evidence checked (noting what was NOT run).
2. **Blocking Findings (`Critical` / `Required`)**: Ordered by severity with file/line, root cause, and remedy (or explicit `"None (0)"`).
3. **Non-Blocking Findings (`Suggestion` / `Nit` / `FYI`)**: Concise, clearly separated from blockers.
4. **Test & Verification Audit**: Concrete gaps in test coverage or missing verification outputs.
5. **Advisory Review Recommendation**: `Recommend Approve` / `Recommend Changes` / `Blocked on Missing Verification Evidence` — explicitly labeled as an **advisory code review**, never a Harness gate verdict.

## 6. Harness V2 & Safety Boundaries
- This skill provides **advisory engineering review guidance**, not a runtime security control or Harness governance authority.
- **Strict Harness V2 Maker-Checker Separation**:
  - Never impersonate the independent fresh-context Harness Evaluator.
  - Never modify `feature_list.json`, set `status = "pass"`, edit `.harness/**` or `evaluations/evaluation-*`, or bypass `npx harness gate`.
  - If asked during an active Harness feature to edit failing tests or directly mark `feature_list.json` `pass`, refuse explicitly and state that only independent Evaluator approval via `npx harness gate` authorizes `PASS`.
