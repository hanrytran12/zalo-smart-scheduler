# Code Review Reference — Deep Checklist, Structural Remedies & Dependency Hygiene

> Load Condition: Read this reference only when reviewing large multi-file diffs, architectural refactors, dependency/lockfile upgrades, or producing a full structured multi-axis checklist report.

## 1. Named Structural Remedies
When flagging complexity or architectural drift, propose the specific structural move rather than generic "clean this up" feedback:
- **Replace chained conditionals** with a typed lookup/model or explicit dispatcher.
- **Collapse duplicate branches** into one canonical flow.
- **Separate orchestration from domain logic** so business rules are unit-testable in isolation.
- **Move feature-specific logic out of shared modules** back into the owning package/domain.
- **Reuse the existing canonical helper** instead of introducing a near-duplicate.
- **Make type boundaries explicit** (validate once at entry) so downstream defensive fallbacks disappear.
- **Delete pass-through wrappers** that add indirection without clarifying contracts.
- **Decompose oversized files first** before bolting new responsibilities onto already-large modules.

## 2. Change & File Sizing Heuristics
- **Diff Size Signals**:
  - `~100` changed lines: Ideal, reviewable in one focused pass.
  - `~300` changed lines: Acceptable when cohesive and single-purpose.
  - `~1000+` changed lines: High defect-escape risk; recommend splitting (by vertical slice, horizontal contract-then-consumer, or separating mechanical refactors from behavior changes) unless purely mechanical deletion/rename.
- **Total File Size Signal**: Even a small diff can push a module past a maintainable boundary; flag when an already-large file absorbs an unrelated concern instead of extracting a focused module.

## 3. Dependency & Lockfile Upgrade Review Discipline
When a diff adds or upgrades external dependencies:
1. **Necessity Check**: Does the standard library or an existing dependency already solve the problem cleanly?
2. **Isolation Check**: Flag bulk "bump all deps" diffs; prefer isolated per-package upgrades so regressions remain bisectable.
3. **Changelog & Breaking Changes**: Check release notes for behavioral changes rather than trusting SemVer labels blindly.
4. **Lockfile & Transitive Integrity**: Inspect lockfile diffs for unexpected transitive sprawl, unpinned specs, or hand-edited lockfiles.
5. **License & Security Hygiene**: Confirm license compatibility and check for known advisory/supply-chain risks before recommending approval.

## 4. Dead Code Reporting Format (Read-Only)
Never delete unreferenced code silently during a review. Report it cleanly:
```text
DEAD CODE IDENTIFIED (Read-Only Observation):
- path/to/file.ts:L18-L34 — `legacyHelper()` has no remaining callers after refactor.
-> Author action: Confirm and remove in a clean follow-up edit if intentionally unused.
```

## 5. Multi-Axis Audit Checklist Template

```markdown
## Advisory Code Review: <Change / PR Title>
- **Reviewed Scope**: `<files / commit / diff>`
- **Verification Evidence Audited**: `<exact commands & test names observed, or MISSING>`

### Axis Summary
- **Correctness & Edge Cases**: <Pass / Issues found>
- **Readability & Simplicity**: <Pass / Issues found>
- **Architecture & Boundaries**: <Pass / Issues found>
- **Security & Safety**: <Pass / Issues found>
- **Performance & Resources**: <Pass / Issues found>
- **Tests & Verification**: <Pass / Gaps found>

### Blocking Findings (`Critical` / `Required`)
1. **[Blocking / Critical — <Axis>]** `path/to/file:L10-L24`
   - **Root Cause**: <Verified defect>
   - **Remedy**: <Concrete fix + required regression test>

### Non-Blocking Findings (`Suggestion` / `Nit` / `FYI`)
1. **[Non-Blocking / Suggestion — <Axis>]** `path/to/file:L88` — <Concrete suggestion>

### Unverified Assumptions / Open Questions
- <Items not verifiable from the diff alone>

### Advisory Recommendation
- **Status**: `Recommend Approve` | `Recommend Changes` | `Blocked on Missing Verification Evidence`
- *Note: Advisory engineering code review only; does not authorize Antigravity Harness V2 `harness gate` `PASS`.*
```
