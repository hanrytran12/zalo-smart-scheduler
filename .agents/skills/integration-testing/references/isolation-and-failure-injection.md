# Integration Testing — Isolation, Failure Injection & Anti-Flakiness

> Read this reference only when building ephemeral DB/filesystem sandboxes, dynamic loopback HTTP stubs, partial-failure/rollback probes, or Windows/Linux cross-platform integration checks.

## 1. Isolation Patterns by Boundary

| Boundary | Hermetic Isolation Pattern | Guaranteed Cleanup Rule |
|----------|----------------------------|-------------------------|
| **Filesystem / CLI** | `fs.mkdtempSync(path.join(os.tmpdir(), "app-it-"))` + run CLI with `cwd: tmpDir` | Close all FDs/streams first, then `fs.rmSync(tmpDir, { recursive: true, force: true })` in `finally` |
| **HTTP Service** | In-process transport (`ASGITransport`) or `server.listen(0, "127.0.0.1")` reading `server.address().port` | `await closeServer(server)` in `finally` / `t.after()` |
| **SQL Database** | Fresh ephemeral DB/schema per suite + migrations applied once + per-test transaction rollback or table truncation | Close connection pool explicitly so runner exits cleanly |
| **External HTTP Dependency** | Local loopback stub `http.createServer` returning scripted `200`, `429` (`Retry-After`), `503`, or delayed timeout | Abort hanging sockets on teardown (`server.closeAllConnections?.()`) |

## 2. Failure-Injection & Rollback Checklist
Every stateful integration seam should include at least one negative/rollback test:
1. **Partial Write / Atomic Rollback**: Inject a failure mid-operation (read-only destination, simulated I/O error, or constraint conflict) and assert that the target state remains completely intact (no partial writes or corrupted manifests).
2. **Auth & Tenant Boundary**: Send real HTTP requests with anonymous, non-owner, and cross-tenant credentials through the real middleware stack.
3. **Contract Violation**: Send invalid JSON, wrong content-type, oversized payloads, or malformed config files and assert exact status codes and clean error envelopes.

## 3. Windows & Linux Cross-Platform Pitfalls
- **Symlinks vs. Junctions**: On Windows without Developer Mode, file symlinks can return `EPERM`, while directory junctions (`"junction"`) succeed without admin rights — test path containment with real junctions on Windows and symlinks on POSIX.
- **File Locks on Teardown**: Windows refuses to delete open files/dirs (`EBUSY`); ensure child processes exit and streams/DB handles close before `rmSync`.
- **Line Endings**: Read binary buffers (`fs.readFileSync`) when asserting LF-only output so text-mode assumptions do not mask CRLF regressions.
