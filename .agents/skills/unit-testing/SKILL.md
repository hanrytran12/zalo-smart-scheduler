---
name: unit-testing
description: "Write fast, isolated, deterministic unit tests asserting public behavior, boundary/negative matrices, and domain invariants with minimal mocking and clear failure diagnostics. Use when authoring or reviewing unit test code. Don't use for overall test-layer strategy (testing-strategy) or real DB/HTTP/filesystem tests (integration-testing)."
---

# Unit Testing

> Primary Type: `KNOWLEDGE` | Bundle: `testing` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [Node.js Test Runner Docs](https://nodejs.org/api/test.html), [pytest Documentation](https://docs.pytest.org/en/stable/), and [Google Testing Blog — Test Behavior, Not Implementation](https://testing.googleblog.com/2013/08/testing-on-toilet-test-behavior-not.html).

## 1. Scope & Activation Boundaries
- **Owns**: Authoring and refactoring fast, hermetic, behavior-focused unit tests for pure logic, parsers, validators, state machines, domain rules, and thin service units — including Arrange-Act-Assert structure, boundary/negative input matrices, fakes-vs-mocks discipline, and deterministic clock/ID/random injection.
- **Composes with**: `testing-strategy` (deciding *which* layer tests each risk), `integration-testing` (testing real DB/HTTP/filesystem boundaries), `systematic-debugging` (writing a failing regression test first), and `verification` (running fresh suites before claiming done).
- **Out of Scope**: High-level test pyramid & CI tier planning (`testing-strategy`), real DB/network/filesystem/CLI harness tests (`integration-testing`), or pre-completion sign-off gates (`verification`).
- **On-Demand Reference**: Read [references/fakes-boundaries-and-idioms.md](references/fakes-boundaries-and-idioms.md) only when choosing between fakes/stubs/mocks, building parameterized boundary tables, or translating idioms across `node:test`, `pytest`, and Vitest/Jest. Skip it for simple pure-function tests.

## 2. Core Unit Testing Invariants
1. **Test Observable Behavior, Not Private Internals**: Assert return values, thrown error types/codes, and observable state changes through the module's **public API**. Avoid asserting private helper call counts (`expect(spy).toHaveBeenCalledTimes(2)`) that break on harmless refactors (`refactoring`) while missing real logic bugs.
2. **One Crisp Behavior per Test Case (AAA)**:
   - Structure every test cleanly as **Arrange -> Act -> Assert** with a descriptive name stating the condition and expected outcome (e.g., `"rejects expired token with TOKEN_EXPIRED"` — never `"test1"` or `"works"`).
   - Keep test logic flat and obvious (avoid `if/for` control flow inside assertions that can silently skip checks).
3. **Cover Boundaries & Negative Paths Systematically**:
   - Never test only one happy path. Exercise: empty/zero values, `null`/`undefined`/missing keys, min/max and off-by-one boundaries, malformed syntax/types, invalid state transitions, and exact error messages/codes.
   - When fixing a bug, add a dedicated regression test that fails **before** the fix and passes **after** the fix.
4. **Prefer Real Values & Narrow In-Memory Fakes Over Heavy Mocks**:
   - Pass real value objects and pure dependencies directly.
   - Only double **non-deterministic or external boundaries** (clocks, random/UUID generators, external HTTP clients) via narrow interfaces or in-memory fakes. If a unit test requires 6 nested mocks to run, the production module is over-coupled or the behavior belongs in `integration-testing`.
5. **100% Determinism & Zero Shared Mutable State**:
   - Every unit test must pass identically regardless of execution order, timezone, locale, OS path separator, or wall-clock time.
   - Inject fixed timestamps (`() => 1700000000000`) and fresh per-test fixtures; forbid `sleep()` waits and real network calls in unit suites.

## 3. Common Failure Modes
- **Mock Tautologies**: Mocking a function to return `{ ok: true }` and asserting `result.ok === true` proves only that the mock works.
- **Over-Broad Exception Assertions**: Writing `assert.throws(() => fn())` without matching the error class/code lets an unrelated `TypeError` turn the test green.
- **Mutated Shared Fixtures**: Reusing one module-level object across tests creates order-dependent ghosts when one test mutates a property.
- **Hidden False Passes**: Forgetting `await` on an async assertion or `assert.rejects(...)` lets failing promises pass silently.

## 4. Verification & Evidence Requirements
Before concluding unit test work, verify:
- [ ] Test runner executes cleanly (`npm test` / `pytest`) with exact passing test names and zero skipped/commented assertions
- [ ] Both positive and negative/boundary error assertions check specific error types/messages/codes
- [ ] Tests run in milliseconds with zero live network, wall-clock `sleep()`, or shared mutable state

## 5. Harness & Safety Boundaries
- This skill provides **advisory unit-testing implementation guidance**, not a test runner or Harness gate.
- Never delete, weaken, or skip existing assertions to make a broken implementation appear green; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
