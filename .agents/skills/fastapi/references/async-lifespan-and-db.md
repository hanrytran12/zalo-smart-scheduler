# FastAPI Reference — Async I/O, Lifespan, Database Sessions & Background Tasks

> Load Condition: Read this reference only when implementing or reviewing FastAPI `lifespan` hooks, shared async clients/pools, `async def` vs. `def` concurrency boundaries, request-scoped database sessions, or `BackgroundTasks`.

## 1. Modern Lifespan Resource Management (Replaces `@app.on_event`)
Group startup acquisition and shutdown cleanup in one `@asynccontextmanager` so leaked sockets, pools, and clients cannot outlive the app:

```python
from contextlib import asynccontextmanager
from typing import Annotated
import httpx
from fastapi import Depends, FastAPI, Request

@asynccontextmanager
async def lifespan(app: FastAPI):
    timeout = httpx.Timeout(connect=5.0, read=15.0, write=10.0, pool=5.0)
    client = httpx.AsyncClient(timeout=timeout)
    app.state.http_client = client
    try:
        yield
    finally:
        await client.aclose()

app = FastAPI(lifespan=lifespan)

def get_http_client(request: Request) -> httpx.AsyncClient:
    return request.app.state.http_client

HttpClientDep = Annotated[httpx.AsyncClient, Depends(get_http_client)]
```

### Lifespan Checklist
- Always wrap `yield` in `try ... finally` so partial-startup or runtime failures still release acquired resources.
- Store shared resources on `app.state` rather than untestable module-level singletons.
- Never mix `@app.on_event("startup"|"shutdown")` with `lifespan` (FastAPI ignores `on_event` hooks once `lifespan` is supplied and considers `on_event` deprecated).

## 2. `async def` vs. `def` Decision Table

| Operation Inside Endpoint / Dependency | Recommended Handler | Rationale |
|----------------------------------------|---------------------|-----------|
| Genuine async drivers (`httpx.AsyncClient`, `asyncpg`, `SQLAlchemy AsyncSession`) | `async def` | Non-blocking cooperative concurrency on the event loop |
| Blocking sync drivers (`psycopg2`, `sqlite3`, `requests`, `boto3`, sync file I/O) | Plain `def` | Starlette dispatches `def` handlers to its AnyIO worker threadpool automatically |
| Mixed async handler needing one unavoidable sync call | `async def` + `await anyio.to_thread.run_sync(fn, ...)` | Offloads only the blocking step without starving other requests |
| Heavy CPU-bound compute (crypto, ML inference, large PDF/image transforms) | Separate worker/process pool (never raw `async def`) | Python GIL + event loop stalls degrade tail latency for all concurrent requests |

## 3. Request-Scoped Database Session Boundaries
Use a `yield` dependency so every request receives an isolated session with explicit commit/rollback behavior:

```python
from collections.abc import AsyncIterator
from typing import Annotated
from fastapi import Depends, Request

async def get_db_session(request: Request) -> AsyncIterator[AsyncSession]:
    session_factory = request.app.state.session_factory
    async with session_factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise

DbDep = Annotated[AsyncSession, Depends(get_db_session)]
```

### Database Discipline Rules
- **Explicit Transactions**: Commit intentionally at service/use-case boundaries, not inside low-level helper queries; roll back on error.
- **No External I/O Inside Open Transactions**: Never hold a DB transaction open while awaiting slow third-party HTTP APIs — fetch external data first or use an outbox pattern.
- **Prevent N+1 & Lazy-Load Traps**: With async ORMs (e.g., SQLAlchemy async), disable implicit lazy loading (`expire_on_commit=False` + explicit `selectinload`/`joinedload`) and map results to explicit Pydantic v2 `response_model` schemas before the session closes.
- **Bounded Queries**: Paginate list endpoints (`limit`/`offset` or cursor with validated upper bounds) so queries cannot return unbounded tables.

## 4. `BackgroundTasks` vs. Durable Task Queues
- **When `BackgroundTasks` Is Appropriate**: Short, best-effort, non-critical post-response side effects (e.g., emitting an audit log or sending a lightweight non-transactional notification) where process restart loss is acceptable.
- **Critical Pitfall — Closed Request Dependencies**: Never pass a request-scoped DB session from `Depends(get_db_session)` into a background task; open a fresh short-lived session inside the background function instead.
- **When NOT to Use `BackgroundTasks`**: Financial/billing writes, retries with backoff, long-running CPU work, or jobs that must survive container restarts. Escalate to a durable queue only when product requirements justify the operational overhead.
