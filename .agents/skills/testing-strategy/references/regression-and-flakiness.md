# Testing Strategy Reference — Regression Suites, Anti-Flakiness & CI Tiers

> Load Condition: Read this reference only when designing a regression-testing policy, diagnosing/eliminating flaky test suites, or structuring multi-tier CI verification pipelines.

## 1. Regression Testing Policy (Absorbed Capability: `regression-testing`)
Regression suites protect previously working behavior across refactors, dependency upgrades, and new features:
1. **Every Confirmed Bug Becomes a Test**: Write the regression test *before* fixing the defect so you observe the red -> green transition directly.
2. **Place at the Lowest Faithful Layer**:
   - Pure logic / parsing / validator defect -> permanent **unit regression test**.
   - Serialization, middleware, SQL, or OS/path defect -> permanent **integration regression test**.
   - Cross-page UI/session defect -> targeted **E2E regression test** only when lower layers cannot reproduce it.
3. **Characterization Tests Before Legacy Refactors**: When modifying untested legacy code, lock in current observable inputs/outputs first so unintended behavioral shifts surface immediately.
4. **Dependency Upgrade Regression Gate**: Run full static + regression suites before and after isolated single-package upgrades (never bulk-upgrade blindly).

## 2. Anti-Flakiness Playbook
Flaky tests erode trust until teams ignore real failures. Eliminate root causes immediately:

| Flake Cause | Concrete Remedy |
|-------------|-----------------|
| Arbitrary `sleep()` / wall-clock races | Wait on explicit promises, events, or bounded condition polls; inject fake clocks |
| Shared filesystem / DB state across tests | Create unique `os.tmpdir()` dirs, isolated schemas/transactions rolled back per test, or ephemeral ports (`port 0`) |
| Test execution order dependence | Reset dependency overrides/mocks in `finally` / `afterEach`; run suites with randomized order periodically |
| Live external network calls | Stub/record external HTTP providers locally in PR tests; isolate live smoke tests to manual/scheduled runs |
| Locale / timezone / OS line-ending drift | Pin UTC timestamps, explicit UTF-8 + LF assertions, and cross-platform `path.join` / forward-slash normalization |

- **Quarantine Rule**: If a genuine external flake blocks CI, track it with an explicit owner and deadline — never silently delete or permanently `.skip` a test covering a critical invariant.

## 3. Pragmatic CI Tiering

| CI Tier | Trigger | Contents | Failure Policy |
|---------|---------|----------|----------------|
| **PR Gate (Required)** | Every commit / PR | Static checks (`type-check`, `lint`, schema/validator), unit suite, fast isolated integration tests | **Hard block** (zero `continue-on-error` bypasses) |
| **Extended Gate (Optional)** | Main merge / nightly | Browser E2E journeys, cross-OS matrix (Linux + Windows), slow migration/upgrade tests | Alert + block release until green |
| **Manual / Release Smoke** | Pre-release | Staging health checks, real-provider integration checks with explicit credentials | Human sign-off required |
