# FastAPI Reference — Error Handling, Security, Observability & Testing

> Load Condition: Read this reference only when designing custom exception handlers, authentication/CORS controls, structured request logging, or `pytest` / `TestClient` / `httpx.AsyncClient` test suites.

## 1. Structured Error Handling
Normalize domain and validation errors into one predictable JSON envelope without leaking stack traces or internal infrastructure details:

```python
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

class ResourceNotFoundError(Exception):
    def __init__(self, resource: str, item_id: str) -> None:
        self.resource = resource
        self.item_id = item_id

def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ResourceNotFoundError)
    async def not_found_handler(_: Request, exc: ResourceNotFoundError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"error": {"code": "NOT_FOUND", "message": f"{exc.resource} '{exc.item_id}' not found"}},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"error": {"code": "VALIDATION_ERROR", "details": exc.errors()}},
        )
```

- Raise `HTTPException` directly for straightforward HTTP-layer rejections (`401`/`403`/`404`/`409`), or raise clean domain exceptions translated by registered handlers so business logic stays decoupled from FastAPI.
- Use `status.HTTP_204_NO_CONTENT` with empty body (`Response(status_code=204)`) for deletes without response payloads.

## 2. Authentication, Authorization & Security Defaults
- **Explicit Auth Dependencies**: Attach authentication and role/scope checks via `Depends(get_current_user)` (or router-level `dependencies=[Depends(...)]`) so protected endpoints fail closed (`401` unauthenticated, `403` unauthorized).
- **CORS Safety**: Explicitly allowlist trusted origins from config. Never combine `allow_origins=["*"]` with `allow_credentials=True`.
- **Input & Payload Hygiene**: Enforce `max_length`, numeric bounds, enum allowlists, and `extra="forbid"` on write schemas; validate file uploads by size limit and safe generated filenames (never trust client paths).
- **Secrets Discipline**: Read keys from environment/secret storage only; never embed default JWT signing keys or API secrets in source code.

## 3. Observability & Structured Logging
- Propagate or generate an `X-Request-ID` header in middleware and bind `request_id`, HTTP `method`, `path`, `status_code`, and `duration_ms` to structured logs.
- Never log `Authorization` headers, cookies, passwords, API keys, or sensitive PII fields.
- Expose a lightweight `/healthz` (liveness) separate from `/readyz` (dependency readiness with tight timeouts).

## 4. Testing with `pytest`, `TestClient`, and `httpx.AsyncClient`

### Synchronous `TestClient` (Triggers `lifespan` Only as Context Manager)
```python
from fastapi.testclient import TestClient

def test_create_task_and_validation_failure() -> None:
    app.dependency_overrides[get_task_repo] = lambda: InMemoryTaskRepo()
    try:
        with TestClient(app) as client:  # Context manager is REQUIRED to trigger lifespan!
            ok = client.post("/v1/tasks", json={"title": "Ship MVP"})
            assert ok.status_code == 201
            bad = client.post("/v1/tasks", json={"title": ""})
            assert bad.status_code == 422
    finally:
        app.dependency_overrides.clear()
```

### Asynchronous `httpx.AsyncClient` + `ASGITransport`
```python
import pytest
from httpx import ASGITransport, AsyncClient

@pytest.mark.anyio
async def test_async_endpoint_with_lifespan() -> None:
    # Important: ASGITransport alone does NOT auto-trigger ASGI lifespan events!
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.get("/v1/tasks")
            assert resp.status_code == 200
```

### Mandatory Test Hygiene Rules
- **Always clear `app.dependency_overrides`** in `finally` (or a pytest fixture teardown) to prevent cross-test state leakage.
- **Test lifespan explicitly**: Verify both startup initialization (`app.state` populated) and clean shutdown teardown without hanging sockets.
- **Cover failure contracts**: Assert exact status codes and JSON error structure for `422` validation errors, `404` missing resources, and `401`/`403` auth denials.
- **Stay deterministic**: Fake external HTTP services and DB fixtures cleanly; never rely on live external endpoints in unit tests.
