---
name: systematic-debugging
description: "Investigate and fix bugs, test failures, build errors, or unexpected behavior through root-cause analysis, minimal hypothesis testing, and regression-test verification. Use before proposing any bug fix. Don't use for clean refactoring, read-only code review, or designing test strategies."
---

# Systematic Debugging

> Primary Type: `PROCESS` | Bundle: `core` | Core Rule: Find the root cause before proposing or applying fixes — symptom patches create recurring failures.

## 1. Scope & Progressive Reference
- **Owns**: Reproducing failures, tracing data flow to root cause across single- or multi-component boundaries, forming falsifiable hypotheses, pinning the defect with a failing reproduction test, applying one targeted root-cause fix, and escalating architectural defects after repeated failures.
- **Composes with**: Downstream `unit-testing` / `integration-testing` (regression test patterns) and `verification` (fresh verification evidence before claiming fixed).
- **Out of Scope**: Refactoring working code for clarity (`refactoring`), read-only PR audits (`code-review`), or designing overall test pyramids (`testing-strategy`).
- **On-Demand Reference**: Read [references/debugging-techniques.md](references/debugging-techniques.md) only when tracing deep call-stack corruption (backward tracing), hardening against recurring bugs (defense-in-depth), or diagnosing timing/async flakiness (condition-based waiting). Skip it for straightforward local bugs.

## 2. Four-Phase Debugging Process
Complete each phase before advancing to the next — never jump straight to guessing patches under time pressure.

### Phase 1 — Root-Cause Investigation
1. **Read Full Diagnostics**: Read the complete error message, stack trace, exit code, line numbers, and surrounding logs without skipping warnings.
2. **Reproduce Consistently**: Establish deterministic reproduction steps (or gather diagnostic evidence if intermittent — never guess from a one-off flake).
3. **Inspect Recent Changes & Environment**: Check `git diff`, recent commits, dependency/config edits, OS/path/line-ending differences, and runtime versions.
4. **Instrument Multi-Component Boundaries**: When failure crosses layers (e.g., UI → API → service → DB, or CLI → script → env), inspect inputs, outputs, and config propagation at each boundary to isolate the exact failing layer before editing logic.
5. **Trace Backward to the Origin**: Locate where invalid state originates rather than patching downstream callers where it crashes.

### Phase 2 — Pattern & Differential Analysis
1. Find a working analogous code path or reference implementation in the repository and read it completely.
2. List every difference between the working path and the failing path (types, ordering, defaults, async/sync boundaries, error propagation, environment variables).
3. Verify assumptions about upstream/downstream dependencies instead of assuming *"that cannot matter."*

### Phase 3 — Single Hypothesis & Minimal Probe
1. State one falsifiable hypothesis explicitly: *"Failure X occurs because component Y does Z under condition W."*
2. Run the smallest possible isolated probe or one-variable test to confirm or falsify it.
3. If falsified, revert the probe and form a new hypothesis — never stack speculative edits on top of unverified changes. If genuinely unsure, state what remains unknown and gather targeted evidence.

### Phase 4 — Minimal Root-Cause Fix & Architecture Escalation
1. **Pin with a Failing Test First**: Write the smallest automated regression test (or deterministic reproducer) that fails before the fix and proves the defect.
2. **Apply One Targeted Fix**: Fix the root cause directly with minimal diff — do **not** bundle unrelated refactors or *"while I'm here"* cleanups.
3. **Verify Completely**: Run the regression test and relevant test/build checks fresh, verifying the original failure is resolved with zero regressions.
4. **Three-Strike Architecture Gate**: If **3 distinct fix attempts** fail — or each fix exposes new breakage in another module — **STOP**. Do not attempt Fix #4 by inertia; report the coupling/design flaw and discuss architectural options with the human.

## 3. Common Failure Modes to Avoid
- *"Quick fix now, investigate later"* (symptom masking causes cascading bugs).
- Changing multiple variables simultaneously (makes causal isolation impossible).
- Modifying or weakening an existing assertion to make a failing test pass without proving the test expectation was wrong.
- Declaring *"environmental/no root cause"* before verifying boundary inputs, timing, and state propagation.

## 4. Verification & Evidence Requirements
Before claiming a bug is fixed, confirm:
- [ ] Root cause (file path, line range, and causal trigger) is explicitly identified
- [ ] Failing reproduction test was observed failing before the fix and passing after
- [ ] Fresh full test/build output shows zero regressions
- [ ] Temporary diagnostic logs or probes were removed cleanly

## 5. Harness & Safety Boundaries
- This skill provides **advisory debugging methodology**, not a Harness runtime controller.
- Under Antigravity Harness V2, keep fixes strictly inside declared feature scope (`plans/<feature-id>.md`), never alter `AGENTS.md`, `.harness/**`, or `evaluations/**`, never auto-commit fixes, and never mark `feature_list.json` `status = "pass"` directly.
