---
name: integration-testing
description: "Write hermetic integration tests verifying real component boundaries (HTTP handlers, databases, filesystems, CLI processes, and auth middleware) with isolated temp fixtures, failure injection, and guaranteed cleanup. Use when testing real I/O seams. Don't use for pure-logic unit tests (unit-testing) or test-layer strategy (testing-strategy)."
---

# Integration Testing

> Primary Type: `KNOWLEDGE` | Bundle: `testing` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [Node.js Test Runner & Temp Isolation](https://nodejs.org/api/fs.html#fsmkdtempsyncprefix-options), [FastAPI Async Integration Testing](https://fastapi.tiangolo.com/advanced/async-tests/), and [Google Testing Blog — Flaky Tests](https://testing.googleblog.com/).

## 1. Scope & Activation Boundaries
- **Owns**: Authoring and hardening real-boundary integration tests across HTTP routers + middleware, SQL databases + migrations/transactions, filesystem/path-safety operations, child CLI processes, and local queue/cache seams — ensuring hermetic isolation, realistic failure injection, deterministic cleanup, and cross-platform reliability.
- **Composes with**: `testing-strategy` (deciding which seams get integration coverage), `unit-testing` (pushing combinatorial edge cases to fast unit tests), `fastapi` (`ASGITransport` / `httpx.AsyncClient` integration patterns), and `verification` (fresh verification before completion).
- **Out of Scope**: Pure domain-logic unit testing (`unit-testing`), overall test pyramid planning (`testing-strategy`), browser UI E2E frameworks, or pre-completion sign-off gates (`verification`).
- **On-Demand Reference**: Read [references/isolation-and-failure-injection.md](references/isolation-and-failure-injection.md) only when configuring ephemeral DB/filesystem sandboxes, dynamic local HTTP test servers, partial-failure/rollback injection, or cross-platform Windows/Linux integration checks. Skip it for simple in-process router tests.

## 2. Core Integration Testing Invariants
1. **Exercise the Real Seam — Never Mock the Boundary Under Test**:
   - An integration test for SQL queries must run against a real database engine (ephemeral SQLite/Postgres/container) with real migrations — not a mocked ORM query builder.
   - An HTTP integration test must run through real routing, middleware, serialization, validation, and auth guards (`httpx.AsyncClient(transport=ASGITransport(app=app))` or ephemeral `127.0.0.1:0` server) rather than calling the handler function directly.
   - A filesystem/installer integration test must write to a real isolated `os.tmpdir()` workspace and verify real bytes, symlinks/junctions, and permissions.
2. **Hermetic Isolation & Guaranteed Teardown**:
   - Create a fresh unique temp directory (`fs.mkdtempSync` / `tmp_path`), isolated database schema/transaction, and dynamic ephemeral port (`0`, never hardcoded `:8080`) per test or suite.
   - Always tear down servers, DB connections, file handles, and temp directories inside `try ... finally` or runner teardown hooks (`t.after(...)` / `yield` fixture) so failed assertions never leave orphan processes or locked files (especially critical on Windows).
   - Never mutate the live repository workspace or unrelated user home directories during integration tests.
3. **Test Failure, Rollback & Security Boundaries Explicitly**:
   - Verify real failure paths across the seam: database unique-constraint violations, transaction rollback on mid-flight errors, `401`/`403`/`422`/`409` HTTP responses, upstream timeout/`503` via local stub HTTP server, malformed on-disk manifests, and symlink/traversal escapes.
4. **Zero Flakiness & Zero Live Internet Calls**:
   - Never call external live SaaS APIs or GitHub from default integration tests; use a local loopback stub HTTP server bound to `127.0.0.1:0`.
   - Replace arbitrary `sleep(500)` waits with explicit readiness signals (server `listening` event, condition polling with bounded timeout, or `child_process` exit promise).
5. **Cross-Platform Hygiene**:
   - Use `path.join` / `path.resolve` rather than hardcoded `/` or `\` assumptions, normalize line endings explicitly when verifying byte integrity, and handle Windows file-handle closing before directory deletion.

## 3. Common Failure Modes
- **Mocked-Out "Integration" Tests**: Mocking the DB driver or HTTP middleware hides real SQL syntax errors, migration drift, and auth bypasses.
- **Hardcoded Ports & Shared Temp Paths**: Using port `3000` or `/tmp/test-out` causes parallel CI runs to collide randomly.
- **Leaked Handles / Orphan Daemons**: Leaving an open HTTP server or DB pool makes the test runner hang indefinitely after all tests pass.
- **Dirtying the Live Repo**: Running CLI/installer tests against `process.cwd()` instead of `os.tmpdir()` corrupts tracked workspace state.

## 4. Verification & Evidence Requirements
Before concluding integration test work, verify:
- [ ] Integration tests exercise the real target boundary (HTTP, DB, FS, or CLI) in an isolated temp/ephemeral environment
- [ ] Both happy paths and failure/rollback/security paths pass deterministically on consecutive runs with zero leftover temp files or open sockets
- [ ] Zero live internet dependencies exist in the default CI integration suite

## 5. Harness & Safety Boundaries
- This skill provides **advisory integration-testing guidance**, not a container orchestrator or Harness gate.
- Never run destructive commands against live user workspaces, external services, or Harness state directories; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
