# Verification Reference — Multi-Check Audit Matrix & Edge Cases

> Load Condition: Read this reference only when auditing complex multi-command verification stories, regression red-green proofs, delegated subagent outputs, or pre-release checklists.

## 1. Regression Red-Green Proof Protocol
When verifying a bug fix or new fail-closed validation check:
1. Confirm the new test or adversarial probe **fails** for the expected reason before the fix (or against a deliberately invalid fixture).
2. Apply the fix / validator rule and re-run the test -> confirm it **passes**.
3. Run the complete repository test and static-check suite -> confirm **zero regressions**.
4. Never report *"regression test verified"* if the test was never observed catching the failure condition.

## 2. Subagent / Delegated Output Verification Checklist
Never relay another agent's summary as verified truth:
1. Inspect `git status --short` and `git diff` to see every actual file created, edited, or deleted.
2. Confirm no files outside authorized scope were modified and no unrelated assertions were weakened.
3. Re-run the build, static check, and test commands directly in the current workspace state.
4. Report discrepancies honestly if the delegated claim disagrees with observed workspace state.

## 3. Multi-Command Pre-Handoff Verification Summary Template

```markdown
## Verification Evidence Summary
- **Workspace State**: `<git rev-parse HEAD>` / `<clean or exact modified file count>`
- **Commands Executed Fresh**:
  1. `<static check / build command>` -> `exit 0` (`<exact counts / 0 issues>`)
  2. `<test suite command>` -> `exit 0` (`<N/N pass, 0 fail>`; key tests: `<verbatim test names>`)
  3. `<harness / audit commands if applicable>` -> `exit 0` (`<exact pass counts>`)
- **Acceptance Criteria Check**:
  - [x] Criterion 1 -> verified in `<file path>`
- **Not Run / Blocked / Limitations**:
  - `<Exact check not executed and concrete reason>`
```
