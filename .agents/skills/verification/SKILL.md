---
name: verification
description: "Verify completion, bug-fix, build, and test claims with fresh command execution, full exit-code inspection, and concrete evidence before reporting success. Use before declaring any task done or ready for review. Don't use for multi-axis code review, debugging root causes, or issuing Harness gate verdicts."
---

# Verification Before Completion

> Primary Type: `EVALUATION` | Bundle: `core` | Boundary: Advisory evidence-verification discipline (never substitutes for independent Antigravity Harness V2 Evaluator approval).

## 1. Scope, Authority Boundary & Progressive Reference
- **Owns**: Enforcing *"evidence before assertions"* before any completion, passing-test, bug-fix, or readiness claim — requiring fresh command runs, full output inspection, exact pass/fail counts, and honest reporting of what was NOT verified.
- **Standalone vs. Antigravity Harness V2 Authority Boundary**:
  - **Standalone Workspaces**: Guides thorough self-verification before reporting completion to the human (never auto-commits or pushes without authorization).
  - **Antigravity Harness V2 Repositories**: Guides Maker self-verification prior to `npx harness submit --json`, or Evaluator independent verification before `npx harness gate`. **Never impersonates the independent Harness Evaluator**, never authorizes `feature_list.json` `status = "pass"` directly, and never bypasses `npx harness gate`.
- **Out of Scope**: Multi-axis code-quality/design review (`code-review`), probabilistic LLM prompt/dataset evaluation (`llm-evaluation`), root-cause bug investigation (`systematic-debugging`), designing test pyramids (`testing-strategy`), or mutating Harness governance files.
- **On-Demand Reference**: Read [references/verification-matrix.md](references/verification-matrix.md) only when auditing complex multi-artifact claims (regression red-green proof, subagent diff audits, or multi-command release checklists). Skip it for simple single-command verification.

## 2. The Five-Step Verification Gate Function
Before stating that any task is fixed, passing, clean, or complete, run all five steps in order:
1. **IDENTIFY**: Name the exact command(s) and check(s) that directly prove the specific claim (linter does not prove build; type-check does not prove runtime tests; one unit test does not prove full regression safety).
2. **RUN FRESH**: Execute the complete command(s) *after* the final edit — never cite pre-edit runs, cached memory, or partial sub-runs.
3. **READ FULL OUTPUT**: Inspect the exit code, pass/fail/skip counts, warnings, and any error lines in full.
4. **RECONCILE CLAIM VS. EVIDENCE**:
   - If the command failed or was not run, report the **exact failure or `NOT_RUN` / `BLOCKED` status** honestly.
   - If the command passed, cite the exact command, exit code, relevant counts/test names, and observed scope.
5. **STATE RESULT WITH PROOF**: Only after Steps 1–4 may you report the verified status — and explicitly note any untested or out-of-scope dimensions.

## 3. Verification Criteria & Evidence Standards
| Claim Type | Required Direct Proof | Insufficient (Reject Immediately) |
|------------|-----------------------|-----------------------------------|
| **Tests pass** | Fresh full test-runner output showing `exit 0`, exact pass/fail/skip counts, and key test names | Prior run before edits, `"should pass"`, partial single-file check |
| **Build / type-check passes** | Fresh compiler/build/check command with `exit 0` and `0` errors | Linter passing, `"looks clean"`, `"no syntax errors noticed"` |
| **Bug fixed** | Failing reproduction observed before fix + passing test and regression suite after fix | Code edited without running the reproduction |
| **Requirements satisfied** | Line-by-line check against every acceptance criterion with file paths/artifacts cited | `"Tests pass so feature is done"` |
| **Subagent / delegated work done** | Direct inspection of actual `git diff`, files written, and independently re-run checks | Trusting the subagent's summary verbatim |

## 4. Red Flags — Stop Immediately
- Hedging language masquerading as verification: `"should work"`, `"probably passes"`, `"seems fixed"`, `"looks good to me"`.
- Declaring `"Done!"` or `"All checks pass!"` before executing the final post-edit run.
- Claiming a skipped, blocked, or mocked check proves live production/runtime behavior.
- Weakening or skipping a failing check to manufacture a green exit code.

## 5. Reporting Format & Limitations
Report verification concisely with:
1. **Executed Commands & Verbatim Outcomes** (exact commands, exit codes, counts, key test names).
2. **Requirement / Scope Checklist** (verified items mapped to file paths).
3. **Explicit Limitations / `NOT_RUN` / `BLOCKED` Items** (what could not be verified and why).

## 6. Harness V2 & Safety Boundaries
- This skill provides **advisory verification discipline**, not a runtime security control or Harness quality gate.
- Never modify `feature_list.json` `status = "pass"`, `.harness/**`, `AGENTS.md`, or `evaluations/evaluation-*` outside sanctioned Harness Evaluator procedures, and never commit or push automatically on passing checks.
