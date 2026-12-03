# Systematic Debugging Reference — Tracing, Defense-in-Depth & Async Flakes

> Load Condition: Read this reference only when debugging deep call-stack state corruption, hardening a system against recurring invalid inputs, or resolving timing/race-condition test failures.

## 1. Backward Root-Cause Tracing
When a crash or bad value surfaces deep inside a utility or leaf layer:
1. Capture the immediate bad input and exact stack trace at the failure site.
2. Inspect the immediate caller: did it construct the bad value, or receive it already corrupted?
3. Repeat upward until you reach the first boundary where valid state becomes invalid (e.g., unchecked external payload, missing default, implicit `cwd`, or stale cache).
4. **Fix at the origin**, never solely by adding a silent fallback in the leaf utility.

## 2. Defense-in-Depth Validation (After Fixing Root Cause)
Once the origin bug is fixed, prevent re-introduction by validating invariants at strategic layers without hiding failures:
- **Entry Boundary**: Validate external inputs/configs strictly at parse time (fail fast with clear error messages).
- **Domain Invariant**: Enforce preconditions on state transitions so invalid objects cannot silently propagate.
- **Destructive / Side-Effect Guard**: Assert path containment, non-empty targets, or expected state immediately before filesystem writes, deletes, or external mutations.
- **Regression Test**: Pin the exact failure input permanently in the automated test suite.

## 3. Condition-Based Waiting (Fixing Timing & Async Flakes)
Never "fix" flaky async tests or race conditions by inserting arbitrary `sleep(500)` delays:
- **Why sleeps fail**: Too short on slow CI machines (intermittent flakes); wastefully slow on fast machines; mask real ordering bugs.
- **Fix instead**:
  1. Wait on an **explicit completion signal** (resolved promise, event listener, stream `end`, HTTP readiness probe, process exit).
  2. When polling an external observable state is unavoidable, poll a **specific condition predicate** at short intervals (`10–25ms`) with a bounded timeout and an informative failure message showing the last observed state.
  3. Inject deterministic clocks/timers in unit tests rather than relying on wall-clock sleeps.
