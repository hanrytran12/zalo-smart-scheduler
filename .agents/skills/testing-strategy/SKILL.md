---
name: testing-strategy
description: "Design pragmatic, risk-based testing strategies choosing the right mix of unit, integration, contract, E2E, and regression tests with anti-flakiness and CI budget discipline. Use when planning test coverage for a project or feature. Don't use for writing individual unit/integration test code or pre-commit verification."
---

# Testing Strategy

> Primary Type: `PROCESS` | Bundle: `core` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Principles (2026-12-03): Risk-based test-layer allocation, behavior-focused assertions, deterministic CI gates, and regression prevention (aligned with [Martin Fowler — Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) and [Google Testing Blog](https://testing.googleblog.com/)).

## 1. Scope & Activation Boundaries
- **Owns**: Deciding *what* needs testing and at *which layer* (unit, integration, contract, E2E, regression, security/adversarial), balancing feedback speed vs. realism, defining regression policies, setting CI test tiers, and preventing flaky suites or vanity coverage theater.
- **Composes with**: Downstream `unit-testing` (writing isolated unit tests), `integration-testing` (DB/API/filesystem boundary harnesses), and `verification` (confirming fresh test execution before completion).
- **Out of Scope**: Low-level unit test authoring mechanics (`unit-testing`), boundary test harness implementation (`integration-testing`), debugging failing code (`systematic-debugging`), or running final pre-completion verification checks (`verification`).
- **On-Demand Reference**: Read [references/regression-and-flakiness.md](references/regression-and-flakiness.md) only when designing a regression-test policy, auditing a flaky test suite, or planning multi-tier CI test pipelines (PR vs. nightly). Skip it for quick per-feature test layer decisions.

## 2. Risk-Based Test Layer Decision Matrix
Match each risk to the **cheapest layer that actually catches the failure mode** — never force E2E tests for pure business logic, and never rely on heavily mocked unit tests to prove real DB/API integration.

| Test Layer | Best For Catching | Avoid Using For | Speed & Isolation |
|------------|-------------------|-----------------|-------------------|
| **Static Checks** (types, schema, lint) | Syntax, type mismatches, broken contracts, policy violations | Runtime logic or integration behavior | Instant; deterministic |
| **Unit Tests** | Pure domain logic, parsers, validators, edge cases, state transitions, error branches | Proving SQL queries, HTTP routing, OS permissions, or third-party SDK wiring | Milliseconds; zero network/DB |
| **Integration Tests** | Real DB queries/migrations, HTTP routers + middleware, filesystem/path safety, serialization, auth boundaries | Exhaustive combinatorial edge-case matrices | Seconds; isolated tmp/container |
| **Contract Tests** | API/schema backward compatibility between independent producer and consumer services | Internal private helper refactoring | Fast; schema/fixture-driven |
| **End-to-End (E2E) Tests** | Critical user journeys across full stack (login, checkout, primary workflow) | Every minor form validation or negative edge case | Slowest; keep count small & high-value |

## 3. Five-Step Strategy Design Process

### Step 1 — Inventory Critical Failure Modes & Blast Radius
List the top risks that would hurt users or corrupt state (data loss, auth bypass, wrong calculations, broken migrations, contract breaks, Windows/Linux path bugs, partial failure recovery). Prioritize test investment by **impact × likelihood**, not uniform percentage targets.

### Step 2 — Allocate Layers & Boundaries
1. Map every high-risk behavior to its primary test layer using the matrix above.
2. Push combinatorial boundary cases down to fast **unit tests**; verify real I/O seams once at **integration tests**; reserve **E2E tests** for `3–10` revenue/mission-critical end-to-end flows.
3. Explicitly define what uses **real local fixtures** (temp dirs, local DB/SQLite/container, in-process ASGI/HTTP client) versus **narrow fakes/stubs** (external paid APIs, clocks, randomness).

### Step 3 — Pin Regression & Adversarial Coverage Rules
- **Bug-Fix Regression Rule**: Every fixed bug gets a permanent regression test at the lowest layer that faithfully reproduces the defect.
- **Security & Negative Paths**: Require explicit negative tests for auth denials, invalid schemas, boundary overflows, path traversal/symlink safety, and error propagation — not just happy paths.
- **Anti-Coverage-Theater Rule**: Never chase arbitrary `100%` line coverage with tautological mock-heavy tests that assert implementation internals (`expect(mock).toHaveBeenCalledTimes(1)`) while missing real behavioral breakage.

### Step 4 — Enforce Determinism & Fast CI Feedback
- Ban arbitrary `sleep()` waits, live internet calls in PR tests, shared mutable global fixtures, and test-order coupling.
- Split suites into **Fast PR Gate** (static + unit + targeted integration, `< 5 min`) and optional **Extended / Nightly Tier** (heavy E2E, load, soak) when needed.

### Step 5 — Emit Concise Test Plan
Record: Risk-to-Layer Matrix, Fixture/Isolation Approach, Regression Policy, CI Tier Commands, and Explicit Out-of-Scope Test Risks (what is NOT covered automatically and why).

## 4. Verification & Evidence Requirements
Before finalizing a testing strategy, verify:
- [ ] Every high-risk requirement or failure mode maps to a concrete test layer and runnable command
- [ ] Integration seams (DB, HTTP, filesystem, auth) are tested without mocking away the seam itself
- [ ] Regression policy and anti-flakiness rules are explicit
- [ ] Test investment matches repository size/stage (no speculative E2E/load-test machinery for small utilities)

## 5. Harness & Safety Boundaries
- This skill provides **advisory test-strategy methodology**, not a runtime test runner or Harness gate.
- Under Antigravity Harness V2, never weaken existing tests or acceptance criteria, never install unapproved test frameworks/browsers without authorization, and never self-authorize `feature_list.json` `status = "pass"`.
