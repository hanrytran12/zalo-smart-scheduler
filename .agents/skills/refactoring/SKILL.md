---
name: refactoring
description: "Simplify and restructure working code to improve clarity, cohesion, and maintainability while preserving exact observable behavior. Use on overly complex, nested, or duplicated code. Don't use for fixing functional bugs, adding new features, or read-only code review."
---

# Refactoring & Code Simplification

> Primary Type: `PROCESS` | Bundle: `core` | Core Rule: Reduce comprehension complexity while preserving observable behavior exactly — never mix refactors with feature changes.

## 1. Scope & Progressive Reference
- **Owns**: Behavior-preserving structural simplification — flattening deep nesting, decomposing oversized functions/modules, clarifying misleading names, removing proven dead code, collapsing duplicated conditionals, and aligning messy code with existing project conventions.
- **When NOT to Refactor**: Code is already clean and readable; you do not yet understand why it exists; the code is hot-path performance-sensitive and simplification regresses speed; or the module is slated for replacement.
- **Out of Scope**: Diagnosing/fixing functional bugs (`systematic-debugging`), implementing new features, or conducting read-only code reviews (`code-review`).
- **On-Demand Reference**: Read [references/simplification-patterns.md](references/simplification-patterns.md) only when selecting concrete structural refactoring moves or reviewing TypeScript/JavaScript, Python, or React before/after simplification idioms. Skip it for straightforward single-function cleanups.

## 2. Five Core Principles
1. **Preserve Behavior Exactly**: Identical outputs, error types/messages, edge-case handling, and side-effect ordering. If an existing behavioral test must be edited to pass, you likely broke behavior — stop and verify.
2. **Match Project Conventions**: Follow `AGENTS.md`, linting/type rules, module export style, naming, and error conventions of neighboring files. Simplification that contradicts repo norms is churn.
3. **Clarity Over Cleverness**: Optimize for how fast another engineer can read and safely modify the code — never compress readable branches into dense one-liners or nested ternaries solely to shrink line count.
4. **Avoid Over-Simplification**: Keep helpers that give domain concepts meaningful names and keep seams required for testing or clear error handling; never delete error checks for aesthetics.
5. **Stay Strictly Within Scope**: Refactor only the requested target or recently modified area. Never perform drive-by refactors of unrelated modules.

## 3. Four-Step Refactoring Process

### Step 1 — Chesterton's Fence (Understand Before Touching)
Before altering or deleting anything, answer from code, tests, and `git blame`/`git log`:
- What responsibility does this code own, who calls it, and what does it call?
- Which edge cases, concurrency constraints, error paths, or historical bug fixes explain its current shape?
- Are existing tests strong enough to catch behavioral regressions? If coverage is missing around risky branches, add characterization tests first before refactoring.

### Step 2 — Identify Concrete Structural Signals
Target measurable signals rather than personal taste:
- Deep nesting (`3+` levels) → early returns / guard clauses or focused helpers.
- Long multi-responsibility functions or modules approaching file-size limits → extract cohesive single-purpose helpers/modules.
- Repeated conditional shape or boolean flag explosions (`fn(true, false, true)`) → named predicates, typed lookup maps, or explicit options objects.
- Pass-through wrappers, speculative single-implementation factories, or proven unreachable dead code → inline or remove safely.
- Generic/misleading names (`data`, `temp`, `getX` that mutates) → accurate domain names; remove comments stating *"what"* while preserving comments explaining *"why."*

### Step 3 — Apply Incrementally & Verify After Every Step
- Make **one small logical restructuring at a time** and run the test/type-check suite after each step.
- If tests fail, revert the step immediately and reassess rather than piling compensating edits on top.
- **Scale Rule**: For mechanical refactors spanning `500+` lines across many files, prefer deterministic AST/codemod tooling over error-prone manual edits (with user approval before installing tools).
- Keep refactoring changes separate from new feature work so diffs stay bisectable and reviewable.

### Step 4 — Evaluate Net Improvement
Compare before vs. after objectively: did concept count and cognitive load decrease without introducing foreign patterns or losing error handling? If not, revert.

## 4. Verification & Evidence Requirements
Before concluding refactoring, confirm:
- [ ] All existing tests pass **without** weakening or altering behavioral expectations
- [ ] Type-check, build, and linter exit 0 with zero new warnings
- [ ] Diff contains strictly scoped behavior-preserving changes (no unrelated drive-by edits)
- [ ] No error paths, edge-case guards, or `"why"` comments were accidentally removed

## 5. Harness & Safety Boundaries
- This skill provides **advisory refactoring methodology**, not a runtime controller.
- Under Antigravity Harness V2, modify only files inside declared feature scope (`plans/<feature-id>.md`), never alter `AGENTS.md`, `.harness/**`, or `evaluations/**`, never auto-commit per step, and never self-authorize `feature_list.json` `status = "pass"`.
