# Unit Testing — Fakes vs. Mocks, Boundary Matrices & Runner Idioms

> Read this reference only when choosing between fakes, stubs, and mocks, designing parameterized boundary matrices, or applying idiomatic patterns in `node:test`, `pytest`, or Vitest/Jest.

## 1. Test Double Selection Guide

| Double Type | Definition | Use When | Avoid When |
|-------------|------------|----------|------------|
| **Real Implementation** | Actual production code/value object | Pure functions, validators, formatters, domain models | Slow I/O, external network, or nondeterminism |
| **Fake** | Working lightweight in-memory implementation (e.g., `Map`-backed store) | Testing stateful workflows against a repository interface | Fake drifts silently from real contract (pair with `integration-testing`) |
| **Stub** | Returns canned value/error for controlled inputs | Injecting fixed clock, fixed UUID, or simulating upstream `503`/timeout | Stubbing internal collaborators just to reach a private branch |
| **Mock / Spy** | Verifies outbound call arguments/side effects | Verifying a critical external side effect (e.g., audit log emitted or webhook invoked with exact idempotency key) | Asserting internal helper call counts on pure refactoring-sensitive code |

## 2. Standard Boundary & Negative Input Matrix
Check every relevant row for public parsers, validators, and domain functions:
1. **Empty / Missing**: `""`, `"   "`, `[]`, `{}`, `null`, `undefined`, missing required key.
2. **Numeric Boundaries**: `-1`, `0`, `1`, `min - 1`, `min`, `max`, `max + 1`, `NaN`, `Infinity`, non-integer float.
3. **String / Encoding**: CRLF (`\r\n`), NUL byte (`\0`), Unicode/multibyte UTF-8, path traversal (`../`), oversized length.
4. **Collections / Uniqueness**: single element, duplicate IDs, unsorted input, cyclic references.
5. **Async / Errors**: rejected promise (`await assert.rejects`), timeout/abort signal, partial failure.

## 3. Runner Idioms Quick Reference
- **Node.js built-in (`node:test` + `node:assert/strict`)**: Zero dependencies; always `await assert.rejects(fn, { code: "ERR_..." })`; use `assert.deepEqual` (strict) and clear failure messages.
- **`pytest`**: Use `@pytest.mark.parametrize` for boundary matrices, `pytest.raises(ValueError, match=...)` for exact error matching, and function-scoped fixtures for fresh state.
- **Vitest / Jest**: Prefer `expect(fn).toThrow(SpecificError)` and `await expect(promise).rejects.toThrow(...)`; call `vi.restoreAllMocks()` / `afterEach` cleanup if any spy is used.
