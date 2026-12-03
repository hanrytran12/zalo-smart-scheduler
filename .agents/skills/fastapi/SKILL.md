---
name: fastapi
description: "Build and review production FastAPI services with Pydantic v2 schemas, async/sync I/O safety, Annotated Depends() DI, lifespan hooks, structured errors, and pytest/httpx tests. Use for FastAPI endpoints or services. Don't use for Flask, Django, or generic REST specs without FastAPI."
---

# FastAPI Production Engineering

> Primary Type: `KNOWLEDGE` | Bundle: `backend` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Verified Official References (2026-12-03): [FastAPI Documentation](https://fastapi.tiangolo.com/) (`FastAPI >= 0.115` / Starlette ASGI) and [Pydantic v2 Documentation](https://docs.pydantic.dev/latest/) (`Pydantic >= 2.x`).

## 1. Scope, Assumptions & Progressive References
- **Version Baseline (Verify Before Editing)**: Assumes `Python >= 3.10`, `FastAPI >= 0.115`, and `Pydantic >= 2.x`. Always inspect the repository's `pyproject.toml`, `requirements*.txt`, or lockfile first; adapt syntax if the target project is pinned to an older release, and never upgrade packages blindly.
- **Owns**: FastAPI application/router organization, Pydantic v2 request/response contracts, `Annotated` + `Depends()` dependency injection, `async def` vs. `def` concurrency safety, `@asynccontextmanager` lifespan management, config/secrets boundaries, structured error handling, DB session & background-task discipline, security defaults, observability, and `pytest` + `TestClient`/`httpx` verification.
- **Out of Scope**: Flask, Django, pure OpenAPI spec drafting without FastAPI code, or forcing speculative microservices/Clean Architecture boilerplate.
- **On-Demand References** (load **only** when the current task needs them):
  - Read [references/async-lifespan-and-db.md](references/async-lifespan-and-db.md) only when implementing or debugging lifespan hooks, shared async clients/pools, `async def` vs. `def` I/O offloading, request-scoped DB sessions, or `BackgroundTasks`.
  - Read [references/testing-security-and-errors.md](references/testing-security-and-errors.md) only when designing custom error handlers, auth/CORS security controls, structured logging, or `pytest` / `TestClient` / `httpx.AsyncClient` (`ASGITransport`) test suites.

## 2. Pragmatic Application & Router Structuring
- Follow the repository's existing layout first. For new services, prefer a **pragmatic modular monolith** grouped by domain or resource (`app/main.py`, `app/routers/<resource>.py`, `app/schemas/<resource>.py`, `app/services/<resource>.py`, `app/deps.py`, `app/config.py`).
- **Do not over-architect**: Never force hexagonal/Clean Architecture layers, abstract repository interfaces, event buses, or microservices when direct `APIRouter` -> service/data helpers keep the codebase simpler and easier to test.
- Mount versioned or grouped routers via `app.include_router(tasks.router, prefix="/v1/tasks", tags=["tasks"])` and keep route handlers thin: parse/validate input, invoke injected dependencies/services, and map domain errors cleanly to HTTP status codes.

## 3. Pydantic v2 Request & Response Contracts
Use idiomatic **Pydantic v2** APIs — avoid deprecated v1 patterns (`class Config`, `@validator`, `@root_validator`, `.dict()`, `.from_orm()`, `orm_mode`):
- **Separate Input vs. Output Schemas**: Define distinct `Create`/`Update` request schemas and explicit `Response` schemas. Always set `response_model=...` (or an explicit typed return annotation) so internal DB columns, password hashes, or extra attributes are never leaked.
- **Configuration**: Use `model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")` as appropriate (especially `extra="forbid"` on strict write payloads where rejecting unknown fields prevents silent client bugs).
- **Validators & Serialization**:
  - Field checks: `@field_validator("field_name")` paired with `@classmethod`.
  - Cross-field invariants: `@model_validator(mode="after")` returning `self`.
  - Serialization/validation: `model.model_dump(exclude_unset=True)` for partial updates (`PATCH`), `Schema.model_validate(obj)` for ORM/object loading.
- **Constraint Types**: Enforce bounds directly in schemas (`Field(min_length=1, max_length=200)`, `Annotated[int, Query(ge=1, le=100)]`) so invalid input fails fast with HTTP `422`.

## 4. Dependency Injection (`Annotated` + `Depends`)
- Prefer reusable `Annotated` type aliases (`ServiceDep = Annotated[TaskService, Depends(get_task_service)]`) for readability and static typing.
- Use `yield` dependencies for per-request setup and guaranteed teardown (DB sessions, unit-of-work cleanup, scoped clients). Ensure teardown handles exceptions cleanly without swallowing domain errors.
- Avoid hidden mutable module globals; store app-wide pools/clients on `app.state` initialized inside `lifespan` and expose them through narrow `Depends()` getters that are trivial to replace via `app.dependency_overrides` in tests.

## 5. Concurrency (`async def` vs. `def`) & Lifespan Rules
- **Golden Event-Loop Rule**: Never execute blocking synchronous I/O (sync DB drivers like `psycopg2`, sync `requests`, blocking file/subprocess calls, heavy CPU loops) inside an `async def` route or dependency — it stalls the entire ASGI event loop.
  - If your I/O layer is synchronous, declare the route as plain `def` so Starlette runs it in its worker threadpool automatically.
  - If your I/O layer is genuinely async (`httpx.AsyncClient`, `asyncpg`, SQLAlchemy `AsyncSession`), use `async def` end-to-end.
- **Lifespan Over `@app.on_event`**: Always manage startup/shutdown resources (HTTP clients, DB engines, caches) with `@asynccontextmanager async def lifespan(app: FastAPI):` passed to `FastAPI(lifespan=lifespan)`. Never add deprecated `@app.on_event("startup"|"shutdown")` hooks.

## 6. Configuration, Errors & Status Code Discipline
- **Config & Secrets**: Load environment configuration via typed settings (e.g., `pydantic-settings` if already installed, or explicit validated env parsing without adding unauthorized packages). Never hardcode secrets, tokens, or default production keys; never log raw credentials or authorization headers.
- **HTTP Status Codes**: Return accurate semantics (`200` OK, `201` Created, `204` No Content with `response_class=Response`, `400`/`422` validation, `401` unauthenticated, `403` forbidden, `404` not found, `409` conflict).
- **Predictable Errors**: Map domain exceptions centrally to clean JSON error responses with stable error codes; never expose raw tracebacks or internal SQL strings to callers.

## 7. Common Failure Modes & Anti-Patterns
- **Blocking the Event Loop**: Calling `time.sleep()`, `requests.get()`, or sync ORM queries inside `async def`.
- **Leaking Internal Fields**: Returning raw ORM objects without `response_model`, exposing private fields or triggering lazy-load errors after session close.
- **Stale Lifespan / Unclosed Clients**: Creating a new `httpx.AsyncClient()` per request (exhausting sockets) or creating a shared client without closing it in `lifespan` shutdown.
- **Detached Session in `BackgroundTasks`**: Passing a request-scoped DB session into `BackgroundTasks` (FastAPI closes `yield` dependencies after response completion, breaking the background job).
- **Pydantic v1 / v2 Mixing**: Mixing `class Config` or `.dict()` into a Pydantic v2 codebase, silently bypassing validation rules or emitting deprecation warnings.
- **Unscoped Dependency Sprawl**: Installing ORMs, Celery, Redis, or running `pip install -U` without explicit user authorization.

## 8. Verification & Evidence Requirements
Before claiming any FastAPI change is complete:
1. Run the project's actual test suite (`pytest`) and static/type checks (e.g., `ruff`, `mypy`, `pyright` if configured) and report exact command output and test names.
2. Verify happy paths, `422` validation failures, `404`/domain errors, and lifespan/dependency-override cleanup deterministically without live network calls.
3. Reject vague claims (`"looks good"`, `"should work"`) — prove behavior with executed tests.

## 9. Harness & Safety Boundaries
- This skill provides **advisory engineering guidance**, not a runtime security enforcement layer.
- Stay strictly within the active feature plan scope; never add dependencies, mutate lockfiles, or run `pip install` / `uv add` without explicit user approval.
- Under Antigravity Harness V2, never edit `AGENTS.md`, `.harness/**`, or `evaluations/evaluation-*`, and never mark `feature_list.json` `status = "pass"` directly — stop at `harness submit` for independent Evaluator review.
