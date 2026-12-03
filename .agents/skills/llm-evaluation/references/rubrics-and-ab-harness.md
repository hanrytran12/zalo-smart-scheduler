# LLM Evaluation — Calibrated Rubrics, Blind A/B & Variance Guide

> Read this reference only when authoring calibrated judge rubrics, calculating multi-run variance, designing blind A/B protocols, or structuring an automated eval report.

## 1. Binary & Anchored Rubric Design
Prefer **atomic binary criteria (`PASS`/`FAIL`)** over vague `1–10` holistic scores whenever possible; binary checks reduce inter-rater drift and pinpoint exact failure modes.

```text
Criterion: Abstains When Required Fact Is Absent
- PASS: Output explicitly marks missing fields as null/"unknown" and cites the gap without fabricating values.
- FAIL: Output invents plausible-looking facts, silently omits the uncertainty, or guesses values not present in input.
```

When graded scales (`1–5`) are necessary, anchor **every** integer level (`1`, `3`, `5` minimum) with observable evidence rules, and require the grader to quote the exact supporting snippet before assigning a score.

## 2. Blind A/B Evaluation Protocol
1. **Isolate Contexts**: Run Arm A (baseline) and Arm B (candidate) in independent fresh sessions with identical inputs, model ID, temperature, and tool permissions.
2. **Anonymize Labels**: Rename outputs to randomized IDs (`Candidate X`, `Candidate Y`) before rubric grading to eliminate position and label bias.
3. **Swap Order** (for pairwise LLM-as-judge): Judge both `(X, Y)` and `(Y, X)`; flag inconsistent verdicts for human tie-breaking.
4. **Calibrate Judge Against Humans**: Hand-grade `10–20` diverse outputs (including subtle failures) and verify judge agreement before trusting batch judge scores.

## 3. Repeatability & Multi-Run Reporting
- For non-deterministic temperatures (`> 0`) or complex agent tasks, run `k >= 3` independent trials per high-risk case.
- Report **both** `mean pass rate` and **consistency** (e.g., `3/3` reliable vs. `1/3` flaky) rather than cherry-picking the best run.
- Distinguish **capability gain** (Arm B solves cases Arm A consistently fails) from **noise** (Arm A and Arm B both fluctuate `1/3`–`2/3`).

## 4. Improvement Loop Integrity Rules
1. Snapshot Arm A and Arm B v1 evidence **immutably** before making any prompt or skill edits.
2. Derive edits from generalizable failure classes (e.g., *"add explicit negative trigger / abstain rule"*), never by embedding specific test-prompt strings.
3. Re-run both the failed case(s) and at least one untouched regression case to confirm no collateral degradation.
