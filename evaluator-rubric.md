# Evaluator Rubric — Antigravity Harness V2

> Independent scoring guide used by the Checker (Evaluator) to assess every submission.
> Score each criterion from 1 to 5. Do not be lenient to avoid conflict.

## Scoring Scale

- **5 — Exemplary**: Thorough, cleanly structured, independently verified with zero blocking defects.
- **4 — Solid**: Meets all acceptance criteria with strong, reproducible evidence; minor polish optional.
- **3 — Acceptable with Caveats**: Works overall, with minor non-blocking gaps to address soon.
- **2 — Deficient**: Missing key requirements, failing checks, broken edge cases, or vague/inaccurate claims.
- **1 — Failing**: Broken, incomplete, violates core harness or security rules, or lacks evidence.

## Criteria

### 1. Build & Compile
- **5**: `npm run check`, `npm run build`, and tests pass cleanly with zero warnings/errors; strict TS, named exports, `0` `any`, `0` circular imports.
- **3**: Builds and passes core checks, with minor non-blocking hygiene notes.
- **1**: Fails type-check/build/tests or introduces broken imports, circular dependencies, or unjustified `any`.

### 2. Harness Completeness (6 Subsystems + V2 Runtime)
- **5**: All 6 subsystems and V2 runtime boundaries remain intact, wired together, and actively enforced.
- **3**: Core files exist, but cross-references or edge transitions have minor non-blocking gaps.
- **1**: Missing required harness files, broken Maker-Checker enforcement, or regressions in existing subsystems.

### 3. Documentation Quality
- **5**: Clear, concise (`< 200` lines on human docs/source/scripts), pure LF, accurate, contradiction-free, progressive disclosure.
- **3**: Accurate overall, with minor wording drift or formatting nits.
- **1**: Outdated, contradictory, fabricated capabilities, or missing required documentation.

### 4. State Management
- **5**: Canonical state (`feature_list.json`, `.harness/runtime-state.json`, `.harness/lock.json`) and projections (`loop-state.md`, `session-handoff.md`, `progress.md`) pass `harness verify --json` with atomic persistence and zero corruption.
- **3**: Valid state with minor non-blocking projection inconsistencies.
- **1**: Schema corruption, torn state, stale/leaked locks, or hidden unfinished work.

### 5. Verification Mechanisms
- **5**: `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`, unit/E2E/shell tests, and independent adversarial probes all pass with genuine failure-path coverage.
- **3**: Mandatory scripts pass, though regression coverage for new edge cases is somewhat thin.
- **1**: Mandatory verification fails, fails open on bad input, skips checks silently, or breaks existing suites.

### 6. Scope Control
- **5**: Strictly one feature at a time; `harness scope-check --json` passes with zero violations; no unauthorized status or scope changes.
- **3**: Mostly scoped, with minor unrelated cleanup.
- **1**: Unrelated feature mixing, scope violation without human approval, or Maker self-marking `"pass"`.

### 7. Session Lifecycle
- **5**: Clean `harness start -> transition -> submit -> handoff` lifecycle, invariant bound `snapshotHash`, resumable state, zero leftover temp artifacts.
- **3**: Lifecycle completes cleanly with minor handoff polish needed.
- **1**: Dirty workspace, stale snapshot after submit, broken recovery, or unsafe state.

### 8. Maker-Checker Loop Effectiveness
- **5**: Fresh-context Evaluator isolation, unbiased handoff packet, immutable report + bound JSON record applied strictly via `harness gate`, accurate `loop-state.md`.
- **3**: Loop followed with minor iteration-log omissions.
- **1**: Maker bypassed Evaluator, overrode verdict, overwrote reports, or skipped `harness gate`.

### 9. Evidence Quality
- **5**: Concrete file paths, exact test names, verbatim `snapshotHash`/`gitHead`, and command outputs 100% independently reproduced.
- **3**: Specific claims present, but missing exact test names or containing factual discrepancies vs disk artifacts. **Auto-FAIL (`< 4`).**
- **1**: Vague assertions (`"works fine"`, `"looks good"`) or fabricated evidence. **Auto-FAIL.**

## Pass Gate & Automatic FAIL Conditions

- **Pass Gate**: Overall average `>= 4.0`, every individual score `>= 3`, Evidence Quality `>= 4` (`SPECIFIC`), `0` blocking issues, and `0` automatic FAIL conditions.
- **Automatic FAIL Conditions** (a high average score NEVER overrides these):
  1. Mandatory verification command (`init.sh`, `npm run check`, `npm test`, `audit-harness.sh`, `harness verify`) exits non-zero.
  2. Illegal state transition or Maker self-approval attempt.
  3. Fabricated, factually contradicted, or vague evidence (`Evidence Quality < 4`).
  4. Unbounded retry loop or bypassed retry/timeout budget.
  5. Silent verification bypass (e.g., failing open on missing/failed mandatory checks).
  6. Data loss, torn-write corruption, or overwritten historical `evaluations/` artifacts.
  7. Unresolved critical security issue (path traversal, symlink escape, secret leakage).
  8. Unsupported platform capabilities or unconfigured remote settings claimed as working/enabled.
